const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I

export function genRoomCode(len = 5) {
  let s = "";
  for (let i = 0; i < len; i++) {
    s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return s;
}

export function uid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

const COLORS = [
  "#f58529", "#dd2a7b", "#8134af", "#515bd4",
  "#00c2a8", "#ffd23f", "#ff6b6b", "#4dabf7",
];
export function randomColor() {
  return COLORS[Math.floor(Math.random() * COLORS.length)];
}

export function initials(name: string) {
  const chars = Array.from(
    new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(name.trim()),
    (g) => g.segment
  );
  return chars.slice(0, 2).join("").toUpperCase() || "?";
}

function hash(str: string) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Same shuffled order on every client (deterministic per room + round) */
export function seededOrder<T extends { id: string }>(
  items: T[],
  seed: string
): T[] {
  return [...items].sort((a, b) => hash(a.id + seed) - hash(b.id + seed));
}

/** Unbiased in-place Fisher-Yates shuffle (returns a new array) */
export function shuffle<T>(items: readonly T[]): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Votes needed to skip a photo: 2/3 of active players, rounded up (2 of 2, 2 of 3, 3 of 4) */
export function skipThreshold(activeCount: number) {
  return Math.max(1, Math.ceil((activeCount * 2) / 3));
}

export function fmtTime(sec: number) {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Local storage helpers for remembering who you are in a room */
export const playerKey = (code: string) => `aux-player-${code}`;
export const nameKey = "aux-name";

/** Keep a whole snippet inside the song */
export const clampStart = (startSec: number, durationSec: number, snippetSec: number) =>
  Math.max(0, Math.min(startSec, Math.max(0, durationSec - snippetSec)));

/** Where a preview clip starts playing: the chosen cut, unless the clip is too short for it */
export const previewStart = (startSec: number, clipSec: number) => Math.min(startSec, Math.max(0, clipSec - 1));
