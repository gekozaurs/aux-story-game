import "server-only";
import { lookupArtistSongs, searchITunes, searchITunesArtists, type ITunesTrack } from "./itunes";
import { searchYtMusic, ytMusicEnabled, type YtMusicSong } from "./ytmusic";

/**
 * Song search for the pick box. Forgiving, but a normal search stays one
 * iTunes call:
 *
 *   1. iTunes search. Any hit that names every query word (whole words or
 *      prefixes) → done, nothing else runs.
 *   2. Otherwise, in parallel on iTunes: the query minus its last word (an
 *      unfinished word or partial artist name), and an artist search whose
 *      catalog is matched against the remaining words (iTunes' index misses
 *      some catalog songs, e.g. Hev Abi "ICED COFFEE O MANGO SHAKE"). Every
 *      candidate is scored locally with prefix and 1–2 letter typo tolerance.
 *   3. Still no hit naming every word → YouTube Music (free, our own Python
 *      function), which handles typos and songs missing from iTunes.
 *
 * If iTunes itself fails (rate limit, timeout), step 2 is skipped and YouTube
 * Music answers alone; only if that fails too does searchSongs throw.
 *
 * Never calls the YouTube Data API. Fallback failures keep what was found.
 */

export type SongHit =
  | ({ source: "itunes" } & ITunesTrack)
  | ({ source: "ytmusic"; itunesId: null; previewUrl: null; artwork: string } & Omit<YtMusicSong, "thumbnail">);

/** Which steps ran, for the X-Search-Path header */
export type SearchStep = "itunes" | "retry" | "artist" | "ytmusic";

export interface SongSearchResult {
  hits: SongHit[];
  steps: SearchStep[];
  /** iTunes failed: these are YouTube Music's results only, so don't cache them for long */
  degraded: boolean;
}

/* ------------------------------ matching ------------------------------- */

/** Lowercase, accents stripped, split on anything that isn't a letter or digit */
export function words(s: string): string[] {
  return s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/** Levenshtein distance, giving up past `max` */
function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      rowMin = Math.min(rowMin, cur[j]);
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

/** Typos allowed for a query word: none under 4 letters, 1 up to 6, then 2 */
const typoBudget = (w: string) => (w.length < 4 ? 0 : w.length <= 6 ? 1 : 2);

/** 1 exact, 0.9 prefix (half-typed word), 0.7 typo, 0 no match */
function wordScore(q: string, hay: string[]): number {
  let best = 0;
  for (const h of hay) {
    if (h === q) return 1;
    if (h.startsWith(q)) best = Math.max(best, 0.9);
    else if (best < 0.7) {
      const budget = typoBudget(q);
      // Compare against the word, and against its start for a half-typed typo
      if (budget && Math.min(editDistance(q, h, budget), editDistance(q, h.slice(0, q.length), budget)) <= budget) {
        best = 0.7;
      }
    }
  }
  return best;
}

interface Scored {
  hit: SongHit;
  /** Mean word score, 0–1 */
  score: number;
  /** Every query word matched exactly or as a prefix */
  strong: boolean;
  /** Every query word matched at all (typos included) */
  relevant: boolean;
  /** The title alone starts with the query */
  titleLead: boolean;
}

function scoreHit(hit: SongHit, query: string[]): Scored {
  const title = words(hit.title);
  const hay = [...title, ...words(hit.artist), ...words(hit.album ?? "")];
  const per = query.map((q) => wordScore(q, hay));
  return {
    hit,
    score: per.reduce((a, b) => a + b, 0) / per.length,
    strong: per.every((s) => s >= 0.9),
    relevant: per.every((s) => s > 0),
    titleLead: query.length > 0 && wordScore(query[0], title.slice(0, 1)) > 0,
  };
}

const rank = (a: Scored, b: Scored) =>
  Number(b.relevant) - Number(a.relevant) ||
  b.score - a.score ||
  Number(b.titleLead) - Number(a.titleLead) ||
  // a tie goes to iTunes: it has a preview and needs no scraper
  Number(b.hit.source === "itunes") - Number(a.hit.source === "itunes");

/** Same song across sources: normalized artist + title */
const songKey = (h: SongHit) => `${words(h.artist).join(" ")}|${words(h.title).join(" ")}`;

/* ------------------------------- steps --------------------------------- */

const fromITunes = (t: ITunesTrack): SongHit => ({ source: "itunes", ...t });

function fromYtMusic(s: YtMusicSong): SongHit {
  const { thumbnail, ...rest } = s;
  return {
    source: "ytmusic",
    ...rest,
    itunesId: null,
    previewUrl: null,
    // YT Music thumbnails come at 120px; the size is in the URL
    artwork: thumbnail?.replace(/=w\d+-h\d+/, "=w544-h544") ?? `https://i.ytimg.com/vi/${s.videoId}/hqdefault.jpg`,
  };
}

/**
 * Catalog songs of up to 2 artists named in the query. The artist's last name
 * word may be half-typed ("masyadong mabulaklak hev" → Hev Abi).
 */
async function artistCatalogHits(term: string, query: string[], country: string): Promise<SongHit[]> {
  const artists = (await searchITunesArtists(term, { country }))
    .map((a) => ({ id: a.artistId, nameWords: words(a.artistName) }))
    .filter(
      (a) =>
        a.nameWords.length > 0 &&
        a.nameWords.every((w, i) => query.includes(w) || (i === a.nameWords.length - 1 && query.some((q) => w.startsWith(q))))
    )
    .slice(0, 2);
  const lists = await Promise.all(artists.map((a) => lookupArtistSongs(a.id, country)));
  return lists.flat().map(fromITunes);
}

/* ------------------------------- search -------------------------------- */

export async function searchSongs(
  term: string,
  opts: { limit?: number; country?: string } = {}
): Promise<SongSearchResult> {
  const limit = opts.limit ?? 15;
  const country = opts.country ?? process.env.ITUNES_COUNTRY ?? "US";
  const query = words(term);
  const steps: SearchStep[] = ["itunes"];

  let primary: SongHit[] = [];
  try {
    primary = (await searchITunes(term, { limit, country })).map(fromITunes);
  } catch (e) {
    // More iTunes calls would only make a rate limit worse
    console.warn("[music/search] iTunes failed, using YouTube Music:", e);
    if (!ytMusicEnabled()) throw e;
    const hits = (await searchYtMusic(term))
      .map((s) => scoreHit(fromYtMusic(s), query))
      .sort(rank)
      .map((s) => s.hit);
    return { hits: hits.slice(0, limit), steps: ["itunes", "ytmusic"], degraded: true };
  }
  if (!query.length || primary.some((h) => scoreHit(h, query).strong)) {
    return { hits: primary, steps, degraded: false };
  }

  // Step 2: iTunes retries, scored locally
  const pool: SongHit[] = [...primary];
  const shorter = query.length >= 2 ? query.slice(0, -1).join(" ") : null;
  const tasks: Promise<SongHit[]>[] = [];
  if (shorter) {
    steps.push("retry");
    tasks.push(searchITunes(shorter, { limit: 50, country }).then((r) => r.map(fromITunes)));
  }
  if (query.length >= 2) {
    steps.push("artist");
    // A long query rarely matches an artist name whole; the shorter one often does
    tasks.push(artistCatalogHits(query.length >= 3 && shorter ? shorter : term, query, country));
  }
  for (const r of await Promise.allSettled(tasks)) if (r.status === "fulfilled") pool.push(...r.value);

  let scored = pool.map((h) => scoreHit(h, query));

  // Step 3: YouTube Music, only if iTunes found nothing that names every word
  if (!scored.some((s) => s.strong) && ytMusicEnabled()) {
    steps.push("ytmusic");
    try {
      const yt = (await searchYtMusic(term)).map(fromYtMusic);
      scored = scored.concat(yt.map((h) => scoreHit(h, query)));
    } catch {
      // timed out / blocked: keep the iTunes results
    }
  }

  // Relevant hits (best first), then the rest of iTunes' own results in its order
  const seenSong = new Set<string>();
  const seenId = new Set<string>();
  const keep = (h: SongHit) => {
    const id = h.source === "itunes" ? `it:${h.itunesId}` : `yt:${h.videoId}`;
    const key = songKey(h);
    if (seenId.has(id) || seenSong.has(key)) return false;
    seenId.add(id);
    seenSong.add(key);
    return true;
  };
  const best = scored
    .filter((s) => s.relevant || s.hit.source === "ytmusic")
    .sort(rank)
    .map((s) => s.hit)
    .filter(keep);
  const rest = primary.filter(keep);
  return { hits: [...best, ...rest].slice(0, limit), steps, degraded: false };
}
