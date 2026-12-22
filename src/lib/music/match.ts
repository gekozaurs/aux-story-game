import "server-only";

/** Shared helpers for ranking YouTube candidates against a catalog (iTunes) track. */

export interface TargetTrack {
  artist: string;
  title: string;
  /** Catalog duration; 0/undefined = unknown (no duration filter) */
  durationSec?: number;
}

export interface VideoCandidate {
  videoId: string;
  title: string;
  /** Channel name (YouTube) or artist names (YouTube Music) */
  channel: string;
  durationSec: number;
}

const OFF = new Set(["0", "false", "off", "no"]);

/** Server-side feature flag: on unless the env var is explicitly turned off. */
export function envFlag(name: string, defaultOn = true): boolean {
  const v = process.env[name]?.trim().toLowerCase();
  if (!v) return defaultOn;
  return !OFF.has(v);
}

export function norm(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Drop "(feat. X)", "[Remastered 2011]", " - Radio Edit" style noise */
export function cleanTitle(t: string): string {
  return t
    .replace(/\s*[([][^)\]]*(feat|ft\.|with |remaster|version|edit|mono|stereo)[^)\]]*[)\]]/gi, "")
    .replace(/\s+-\s+.*(remaster|version|edit|mono|stereo).*$/i, "")
    .trim();
}

export function primaryArtist(artist: string): string {
  return norm(artist.split(/,|&| feat\.? | ft\.? | x /i)[0] ?? "");
}

/** Normalized cache key: same song from any client maps to one row */
export function cacheKey(artist: string, title: string): string {
  return `${primaryArtist(artist)}::${norm(cleanTitle(title))}`.slice(0, 300);
}

/** How far a video's length may drift from the catalog length */
export function durationTolerance(durationSec: number): number {
  return Math.max(10, Math.round(durationSec * 0.07));
}

const UNWANTED = ["live", "cover", "karaoke", "instrumental", "remix", "sped up", "slowed", "nightcore", "8d", "reverb", "acoustic", "reaction"];
const TOPIC = /\s[-–—]\s*Topic$/i;

/**
 * Score a candidate. Higher is better; null = reject.
 * Prefers "Artist – Topic" channels and "Official Audio" uploads.
 */
export function scoreCandidate(c: VideoCandidate, target: TargetTrack): number | null {
  if (!c.videoId) return null;

  let durBonus = 0;
  if (target.durationSec && c.durationSec > 0) {
    const tol = durationTolerance(target.durationSec);
    const diff = Math.abs(c.durationSec - target.durationSec);
    if (diff > tol) return null;
    durBonus = 2 * (1 - diff / tol);
  }

  const want = norm(cleanTitle(target.title));
  const got = norm(cleanTitle(c.title));
  let titleScore: number;
  if (want && (got.includes(want) || want.includes(got))) {
    titleScore = 4;
  } else {
    const wantTokens = new Set(want.split(" ").filter(Boolean));
    const gotTokens = new Set(got.split(" "));
    let hits = 0;
    for (const t of wantTokens) if (gotTokens.has(t)) hits++;
    const overlap = hits / Math.max(1, wantTokens.size);
    if (overlap < 0.5) return null;
    titleScore = 3 * overlap;
  }

  const pa = primaryArtist(target.artist);
  const artistScore = pa && (norm(c.channel).includes(pa) || got.includes(pa)) ? 3 : 0;

  let bonus = 0;
  if (TOPIC.test(c.channel)) bonus += 3;
  const rawTitle = norm(c.title);
  if (rawTitle.includes("official audio")) bonus += 2;
  else if (rawTitle.includes("official video") || rawTitle.includes("official music video")) bonus += 1;
  if (rawTitle.includes("lyric")) bonus -= 1;

  const wantRaw = norm(target.title);
  let penalty = 0;
  for (const w of UNWANTED) {
    const re = new RegExp(`\\b${w}\\b`);
    if (re.test(rawTitle) && !re.test(wantRaw)) penalty += 4;
  }

  return titleScore + artistScore + durBonus + bonus - penalty;
}

/** Rank candidates best-first, dropping rejects and duplicate ids */
export function rankCandidates<T extends VideoCandidate>(cands: T[], target: TargetTrack): T[] {
  const seen = new Set<string>();
  return cands
    .map((c) => ({ c, s: scoreCandidate(c, target) }))
    .filter((x): x is { c: T; s: number } => x.s !== null)
    .sort((a, b) => b.s - a.s)
    .map((x) => x.c)
    .filter((c) => (seen.has(c.videoId) ? false : (seen.add(c.videoId), true)));
}

export function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}
