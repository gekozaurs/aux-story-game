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

/**
 * The rules below (norm → scoreCandidate) are mirrored in api/ytmusic.py.
 * Change both together.
 */

/** Letters NFKD leaves alone, so "Altın Gün" and "Altin Gün" compare equal */
const LETTERS: Record<string, string> = { ı: "i", ø: "o", ł: "l", đ: "d", ß: "ss", æ: "ae", œ: "oe" };

/** Lowercase, Latin accents stripped, punctuation → spaces. Other scripts stay as they are. */
export function norm(s: string): string {
  const out = s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/[ıøłđßæœ]/g, (ch) => LETTERS[ch])
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return out || s.trim().toLowerCase(); // all symbols ("¥$", "?"): keep them
}

/** Words that mean "a different recording". Tested on norm()'d text. */
const VERSIONS: [string, RegExp][] = [
  ["live", /\b(live|concert|sessions?|performs|unplugged|tiny desk|kexp)\b/],
  ["remix", /\b(remix|rework|mashup|bootleg)\b/],
  ["hardtekk", /\b(hardtekk?|tekk|hardstyle)\b/],
  ["slowed", /\b(slowed|reverb)\b/],
  ["sped-up", /\b(sped up|speed up|nightcore)\b/],
  ["instrumental", /\b(instrumental|backing track|type beat)\b/],
  ["karaoke", /\b(karaoke|tribute|made (popular|famous) by|originally performed|in the style of)\b/],
  ["cover", /\b(cover|covered)\b/],
  ["acoustic", /\bacoustic\b/],
  ["a-cappella", /\ba ?capp?ella\b/],
  ["piano", /\bpiano (version|cover|tutorial)\b/],
  ["extended", /\bextended\b/],
  ["demo", /\bdemo\b/],
  ["re-recording", /\b(taylor s version|re ?record(ed|ing))\b/],
  ["8d", /\b8d\b/],
  ["bass-boosted", /\bbass boost(ed)?\b/],
  ["reaction", /\breaction\b/],
];

function versionsOf(s: string): Set<string> {
  const n = norm(s);
  return new Set(VERSIONS.filter(([, re]) => re.test(n)).map(([name]) => name));
}

const HARMLESS_BRACKET =
  /\s*[([](?:\s*(?:(?:feat|ft|featuring|with|from|explicit|clean|mono|stereo)\b|(?:single|album|original) version|original mix|radio edit|bonus track)|[^)\]]*\bremaster)[^)\]]*[)\]]/gi;
const HARMLESS_SUFFIX =
  /\s+[-–—]\s+(?:(?:feat|ft)\b.*|[^-–—]*\bremaster.*|(?:single|album|original) version|original mix|radio edit|bonus track|explicit|clean|mono|stereo)\s*$/i;

/**
 * Drop tags that don't change the recording: "(feat. X)", "[Remastered 2011]",
 * '(From "Film")', " - Radio Edit". Everything else stays: "(Taylor's Version)"
 * and "[Extended Version]" are different songs.
 */
export function cleanTitle(t: string): string {
  const keepVersions = (tag: string) => (versionsOf(tag).size ? tag : "");
  return t.replace(HARMLESS_BRACKET, keepVersions).replace(HARMLESS_SUFFIX, keepVersions).trim();
}

const ARTIST_SPLIT = /,\s*|\s&\s|\s(?:feat|ft)\.?\s|\sx\s/i;

/** Every credited name, first one first */
function artistParts(artist: string): string[] {
  return artist.split(ARTIST_SPLIT).filter((a) => a.trim()).map(norm);
}

export function primaryArtist(artist: string): string {
  return artistParts(artist)[0] ?? "";
}

/**
 * Normalized cache key: same song from any client maps to one row. Bump the
 * prefix when matching changes, so older matches are ignored (they expire in ≤ 30 days).
 */
export function cacheKey(artist: string, title: string): string {
  return `v2|${primaryArtist(artist)}::${norm(cleanTitle(title))}`.slice(0, 300);
}

/** How far a video's length may drift from the catalog length */
export function durationTolerance(durationSec: number): number {
  return Math.max(10, Math.round(durationSec * 0.07));
}

/** Same song length, within tolerance. Unknown lengths pass. */
export function sameLength(a: number | null | undefined, b: number | null | undefined): boolean {
  return !a || !b || Math.abs(a - b) <= durationTolerance(a);
}

const squash = (s: string) => s.replace(/ /g, "");

/** `name` as whole words (any position for scripts that don't space words) */
const hasName = (hay: string, name: string) =>
  /[^\x00-\x7f]/.test(name) ? hay.includes(name) : ` ${hay} `.includes(` ${name} `);

/**
 * How well an upload credits the artist: by channel (3) or in its title (2),
 * one less when only a featured artist is named. 0 = not this artist.
 */
function artistScore(channel: string, title: string, target: TargetTrack): number {
  const parts = artistParts(target.artist);
  if (!parts.length) return 1; // no artist asked for: nothing to check
  const ch = norm(channel).replace(/(vevo| topic| official)$/, "").trim();
  // Take the song's own name out first, so a song named like the artist proves nothing
  const rest = norm(title).replace(norm(cleanTitle(target.title)), " ").replace(/\s+/g, " ");
  const credit = (name: string) => {
    const s = squash(name);
    if (hasName(ch, name) || squash(ch) === s || (s.length >= 5 && squash(ch).startsWith(s))) return 3;
    return hasName(rest, name) ? 2 : 0;
  };
  const main = Math.max(credit(norm(target.artist)), credit(parts[0]));
  if (main) return main;
  const guest = Math.max(0, ...parts.slice(1).filter((p) => p.length > 1).map(credit));
  return guest ? guest - 1 : 0;
}

/** The song's own words: no version words ("hardtekk"), no censored ones ("N***a") */
function titleWords(title: string): Set<string> {
  let t = norm(cleanTitle(title).replace(/\S*\*\S*/g, " "));
  for (const [, re] of VERSIONS) t = t.replace(re, " ");
  return new Set(t.split(" ").filter(Boolean));
}

const TOPIC = /\s[-–—]\s*Topic$/i;

/**
 * Score a YouTube upload. Higher is better; null = reject. The artist must be
 * credited, the length must fit, and both must be the same version (a remix only
 * matches a remix): "not found" beats playing the wrong song.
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

  const wantVersions = versionsOf(target.title);
  const gotVersions = versionsOf(c.title);
  const artistVersions = versionsOf(target.artist); // a band called "Live" isn't a live take
  for (const v of wantVersions) if (!gotVersions.has(v)) return null;
  for (const v of gotVersions) if (!wantVersions.has(v) && !artistVersions.has(v)) return null;

  const artist = artistScore(c.channel, c.title, target);
  if (!artist) return null;

  const want = norm(cleanTitle(target.title));
  const got = norm(cleanTitle(c.title));
  let titleScore: number;
  if (want === got) {
    titleScore = 5;
  } else if (want && got && (got.includes(want) || want.includes(got))) {
    titleScore = 4;
  } else {
    const wantTokens = titleWords(target.title);
    const gotTokens = titleWords(c.title);
    let hits = 0;
    for (const t of wantTokens) if (gotTokens.has(t)) hits++;
    const overlap = hits / Math.max(1, wantTokens.size);
    if (overlap <= 0.5) return null;
    titleScore = 3 * overlap;
  }

  let bonus = 0;
  if (TOPIC.test(c.channel)) bonus += 3;
  const rawTitle = norm(c.title);
  if (rawTitle.includes("official audio")) bonus += 2;
  else if (rawTitle.includes("official video") || rawTitle.includes("official music video")) bonus += 1;
  if (rawTitle.includes("lyric")) bonus -= 1;
  if (/\bclean\b/.test(rawTitle) && !/\bclean\b/.test(norm(target.title))) bonus -= 1;

  return titleScore + artist + durBonus + bonus;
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
