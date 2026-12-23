import type { Player, RoomBoard } from "@/types/game";

/** First path segments that are Pinterest pages, not usernames */
const RESERVED = new Set([
  "pin", "search", "ideas", "today", "explore", "business", "settings",
  "_", "login", "signup", "categories", "topics", "videos",
]);

export interface ParsedBoard {
  /** Canonical board page, e.g. https://www.pinterest.com/user/board/ */
  url: string;
  /** RSS feed, e.g. https://www.pinterest.com/user/board.rss */
  rssUrl: string;
  /** "user/board" */
  label: string;
}

/**
 * Turns any Pinterest board link (www., ph., uk., .co.uk, with or without
 * a trailing slash, query string or .rss) into its canonical RSS feed URL.
 * Returns null for links that are not a board (a single pin, search, etc.).
 */
export function parsePinterestBoard(raw: string): ParsedBoard | null {
  let input = raw.trim();
  if (!input) return null;
  if (!/^https?:\/\//i.test(input)) input = `https://${input}`;

  let u: URL;
  try {
    u = new URL(input);
  } catch {
    return null;
  }
  // pinterest.com, ph.pinterest.com, pinterest.co.uk, www.pinterest.de ...
  if (!/(^|\.)pinterest\.[a-z.]{2,6}$/i.test(u.hostname)) return null;

  const parts = u.pathname
    .split("/")
    .filter(Boolean)
    .map((p) => decodeURIComponent(p));
  if (parts.length < 2) return null;

  const user = parts[0];
  const board = parts[1].replace(/\.rss$/i, "");
  if (!user || !board || RESERVED.has(user.toLowerCase())) return null;
  if (/[\s<>"]/.test(user + board)) return null;

  const u8 = encodeURIComponent(user);
  const b8 = encodeURIComponent(board);
  return {
    url: `https://www.pinterest.com/${u8}/${b8}/`,
    rssUrl: `https://www.pinterest.com/${u8}/${b8}.rss`,
    label: `${user}/${board}`,
  };
}

const PIN_THUMB = /^(https?:\/\/i\.pinimg\.com)\/(?:236x|474x|564x)\//i;

/** i.pinimg.com thumbnail -> full-resolution original (other URLs unchanged) */
export function hiResPin(url: string): string {
  return url.replace(PIN_THUMB, "$1/originals/");
}

/** Any size of a pin's image: /originals/, /1200x/, /736x/ ... */
const PIN_SIZE = /^(https?:\/\/i\.pinimg\.com)\/(?:originals|\d+x\d*)\//i;

const pinAt = (url: string, size: "originals" | "1200x" | "736x") => url.replace(PIN_SIZE, `$1/${size}/`);

/**
 * URLs to try, in order, for showing a photo. Pins show at 1200px: as sharp as
 * the original in the story card, without the 12-megapixel ones (~46 MB each
 * once decoded). Some originals are missing; the smaller sizes always exist.
 * Rooms store the original, and "Save story" uses it. Other URLs: just the URL.
 */
export function displayUrls(url: string): string[] {
  return PIN_SIZE.test(url) ? [pinAt(url, "1200x"), pinAt(url, "originals"), pinAt(url, "736x")] : [url];
}

/** The size every screen shows (one size, so it's downloaded once) */
export const displayUrl = (url: string): string => displayUrls(url)[0];

/** Full resolution of a pin shown at any size (other URLs unchanged) */
export const originalUrl = (url: string): string => pinAt(url, "originals");

/** What to use instead of a pin's original when it's missing, best first */
export function originalFallbacks(url: string): string[] {
  return /i\.pinimg\.com\/originals\//i.test(url) ? [pinAt(url, "1200x"), pinAt(url, "736x")] : [];
}

/**
 * Boards that count right now: ticked, and added by someone who is still
 * in the room. When none are left the game falls back to the default images.
 */
export function activeBoards(boards: RoomBoard[], players: Player[]): RoomBoard[] {
  const present = new Set(players.filter((p) => p.active).map((p) => p.id));
  return boards.filter((b) => b.enabled && present.has(b.added_by));
}
