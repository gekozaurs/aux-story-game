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

interface RawArtist {
  wrapperType?: string;
  artistId?: number;
  artistName?: string;
}

/** Artist search (entity=musicArtist) */
export async function searchITunesArtists(term: string, opts: { limit?: number; country?: string } = {}) {
  const url = new URL("https://itunes.apple.com/search");
  url.searchParams.set("term", term);
  url.searchParams.set("media", "music");
  url.searchParams.set("entity", "musicArtist");
  url.searchParams.set("limit", String(opts.limit ?? 5));
  url.searchParams.set("country", opts.country ?? process.env.ITUNES_COUNTRY ?? "US");
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  if (!res.ok) throw new Error(`iTunes ${res.status}`);
  const json = (await res.json()) as { results?: RawArtist[] };
  return (json.results ?? [])
    .filter((a): a is Required<RawArtist> => a.wrapperType === "artist" && !!a.artistId && !!a.artistName)
    .map((a) => ({ artistId: a.artistId, artistName: a.artistName }));
}

/** An artist's songs, features included (iTunes caps lookups at 200) */
export function lookupArtistSongs(artistId: number, country?: string) {
  const url = new URL("https://itunes.apple.com/lookup");
  url.searchParams.set("id", String(artistId));
  url.searchParams.set("entity", "song");
  url.searchParams.set("limit", "200");
  url.searchParams.set("country", country ?? process.env.ITUNES_COUNTRY ?? "US");
  return call(url);
}
