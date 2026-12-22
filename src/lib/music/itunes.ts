import "server-only";

/** iTunes Search API wrapper (no key needed). Catalog search + 30s previews. */

export interface ITunesTrack {
  itunesId: number;
  title: string;
  artist: string;
  album: string | null;
  /** 600×600 artwork */
  artwork: string;
  durationSec: number;
  /** 30s AAC preview, if Apple has one */
  previewUrl: string | null;
  explicit: boolean;
}

interface RawITunes {
  wrapperType?: string;
  kind?: string;
  trackId?: number;
  trackName?: string;
  artistName?: string;
  collectionName?: string;
  artworkUrl100?: string;
  artworkUrl60?: string;
  trackTimeMillis?: number;
  previewUrl?: string;
  trackExplicitness?: string;
}

const TIMEOUT_MS = 3000;

function normalize(r: RawITunes): ITunesTrack | null {
  if (r.wrapperType !== "track" || r.kind !== "song" || !r.trackId || !r.trackName) return null;
  const art = r.artworkUrl100 ?? r.artworkUrl60 ?? "";
  return {
    itunesId: r.trackId,
    title: r.trackName,
    artist: r.artistName ?? "",
    album: r.collectionName ?? null,
    artwork: art.replace(/\/\d+x\d+(bb)?\.(jpg|png|webp)$/i, "/600x600bb.$2"),
    durationSec: r.trackTimeMillis ? Math.round(r.trackTimeMillis / 1000) : 0,
    previewUrl: r.previewUrl?.startsWith("https://") ? r.previewUrl : null,
    explicit: r.trackExplicitness === "explicit",
  };
}

async function call(url: URL): Promise<ITunesTrack[]> {
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  if (!res.ok) throw new Error(`iTunes ${res.status}`);
  const json = (await res.json()) as { results?: RawITunes[] };
  return (json.results ?? []).map(normalize).filter((t): t is ITunesTrack => t !== null);
}

export function searchITunes(term: string, opts: { limit?: number; country?: string } = {}) {
  const url = new URL("https://itunes.apple.com/search");
  url.searchParams.set("term", term);
  url.searchParams.set("media", "music");
  url.searchParams.set("entity", "song");
  url.searchParams.set("limit", String(opts.limit ?? 15));
  url.searchParams.set("country", opts.country ?? process.env.ITUNES_COUNTRY ?? "US");
  return call(url);
}

export async function lookupITunes(id: number, country?: string): Promise<ITunesTrack | null> {
  const url = new URL("https://itunes.apple.com/lookup");
  url.searchParams.set("id", String(id));
  url.searchParams.set("entity", "song");
  url.searchParams.set("country", country ?? process.env.ITUNES_COUNTRY ?? "US");
  const [t] = await call(url);
  return t ?? null;
}

/* ------------------------------------------------------------------------ */
/* Song search with an artist-catalog fallback                              */
/* ------------------------------------------------------------------------ */

/** Lowercase, accents stripped, split on anything that isn't a letter or digit */
function words(s: string): string[] {
  return s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/** Every query word starts some word of the haystack (prefix, so a half-typed last word still counts) */
function coversAll(query: string[], haystack: string[]): boolean {
  return query.every((q) => haystack.some((h) => h.startsWith(q)));
}

/** A result that names every query word in its title, artist or album */
function isStrongMatch(t: ITunesTrack, query: string[]): boolean {
  return coversAll(query, words(`${t.title} ${t.artist} ${t.album ?? ""}`));
}

interface RawArtist {
  wrapperType?: string;
  artistId?: number;
  artistName?: string;
}

/** Up to 2 artists whose whole name appears in the query */
async function artistsNamedIn(term: string, query: string[], country: string) {
  const url = new URL("https://itunes.apple.com/search");
  url.searchParams.set("term", term);
  url.searchParams.set("media", "music");
  url.searchParams.set("entity", "musicArtist");
  url.searchParams.set("limit", "5");
  url.searchParams.set("country", country);
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  if (!res.ok) throw new Error(`iTunes ${res.status}`);
  const json = (await res.json()) as { results?: RawArtist[] };
  return (json.results ?? [])
    .filter((a): a is Required<RawArtist> => a.wrapperType === "artist" && !!a.artistId && !!a.artistName)
    .map((a) => ({ id: a.artistId, nameWords: words(a.artistName) }))
    .filter((a) => a.nameWords.length > 0 && a.nameWords.every((w) => query.includes(w)))
    .slice(0, 2);
}

/** An artist's catalog (up to 200 songs, features included), matched against the rest of the query */
async function catalogMatches(artistId: number, rest: string[], country: string): Promise<ITunesTrack[]> {
  const url = new URL("https://itunes.apple.com/lookup");
  url.searchParams.set("id", String(artistId));
  url.searchParams.set("entity", "song");
  url.searchParams.set("limit", "200");
  url.searchParams.set("country", country);
  const songs = await call(url);
  const restJoined = rest.join(" ");
  return songs
    .filter((t) => coversAll(rest, words(t.title)))
    .map((t) => {
      const title = words(t.title).join(" ");
      // exact title first, then titles that start with the query, then shorter titles
      const rank = title === restJoined ? 0 : title.startsWith(restJoined) ? 1 : 2;
      return { t, rank };
    })
    .sort((a, b) => a.rank - b.rank || a.t.title.length - b.t.title.length)
    .map(({ t }) => t);
}

/**
 * Song search for the pick box. iTunes' search index misses some catalog songs
 * (e.g. Hev Abi "ICED COFFEE O MANGO SHAKE" never comes back for any phrasing),
 * so when no result names every query word, look for an artist named in the
 * query and match the remaining words against their catalog. Normal searches
 * that already match make no extra calls. Fallback failures fall back to the
 * primary results.
 */
export async function searchSongs(term: string, opts: { limit?: number; country?: string } = {}) {
  const limit = opts.limit ?? 15;
  const country = opts.country ?? process.env.ITUNES_COUNTRY ?? "US";
  const primary = await searchITunes(term, { limit, country });

  const query = words(term);
  if (query.length < 2 || primary.some((t) => isStrongMatch(t, query))) return primary;

  try {
    const artists = await artistsNamedIn(term, query, country);
    const lists = await Promise.all(
      artists.map((a) => {
        const rest = query.filter((w) => !a.nameWords.includes(w));
        return rest.length ? catalogMatches(a.id, rest, country) : Promise.resolve([]);
      })
    );
    const extra = lists.flat();
    if (!extra.length) return primary;

    const seen = new Set<number>();
    return [...extra, ...primary]
      .filter((t) => !seen.has(t.itunesId) && (seen.add(t.itunesId), true))
      .slice(0, limit);
  } catch {
    return primary;
  }
}
