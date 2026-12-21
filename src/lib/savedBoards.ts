import { useSyncExternalStore } from "react";
import { parsePinterestBoard } from "@/lib/pinterest";

/* ------------------------------------------------------------------ */
/*  Saved Pinterest boards: one localStorage list shared by the device  */
/* ------------------------------------------------------------------ */

/** One board a player saved for later games. */
export interface SavedBoard {
  id: string;
  /** Display label (board title from the feed, or "user/board") */
  name: string;
  /** Canonical board page, e.g. https://www.pinterest.com/user/board/ */
  url: string;
  /** "user/board" */
  boardId: string;
  /** https://www.pinterest.com/user/board.rss */
  rssUrl: string;
  /** Pins imported at save time (thumbnail URLs). May be empty. */
  images: { url: string }[];
  /** ISO timestamp of the last save */
  savedAt: string;
}

export type SaveResult =
  | { ok: true; board: SavedBoard; updated: boolean; trimmed: boolean }
  | { ok: false; error: string };

/** Stored pins per board, so a handful of boards stays well under the quota */
export const MAX_SAVED_IMAGES = 60;
/** Saved boards per device */
export const MAX_SAVED_BOARDS = 40;

/** Every player name on this device shares one crate */
const KEY = "aux-stories:saved-boards";
/** Older builds kept one list per display name: "aux-saved-boards:<name>" */
const LEGACY_PREFIX = "aux-saved-boards:";
const VERSION = 1;
const EMPTY: readonly SavedBoard[] = Object.freeze([]);

/* --------------------------- validation --------------------------- */

const isStr = (v: unknown): v is string => typeof v === "string" && v.length > 0;

function cleanImages(v: unknown): { url: string }[] {
  if (!Array.isArray(v)) return [];
  const out: { url: string }[] = [];
  const seen = new Set<string>();
  for (const it of v) {
    const url = typeof it === "string" ? it : (it as { url?: unknown } | null)?.url;
    if (!isStr(url) || !/^https:\/\//i.test(url) || seen.has(url)) continue;
    seen.add(url);
    out.push({ url });
    if (out.length >= MAX_SAVED_IMAGES) break;
  }
  return out;
}

/** Anything unexpected in one entry drops that entry, never the whole list. */
function cleanBoard(v: unknown): SavedBoard | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (!isStr(o.url)) return null;
  const parsed = parsePinterestBoard(o.url);
  if (!parsed) return null;
  const savedAt = isStr(o.savedAt) && !Number.isNaN(Date.parse(o.savedAt)) ? o.savedAt : new Date(0).toISOString();
  return {
    id: isStr(o.id) ? o.id.slice(0, 64) : parsed.label,
    name: isStr(o.name) ? o.name.slice(0, 120) : parsed.label,
    url: parsed.url,
    boardId: parsed.label,
    rssUrl: parsed.rssUrl,
    images: cleanImages(o.images),
    savedAt,
  };
}

function parse(raw: string | null): SavedBoard[] {
  if (!raw) return [];
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return [];
  }
  // Accept { v, boards: [...] } and a bare array (forgiving of older/hand-edited data)
  const list = Array.isArray(data) ? data : (data as { boards?: unknown } | null)?.boards;
  if (!Array.isArray(list)) return [];
  const out: SavedBoard[] = [];
  const urls = new Set<string>();
  for (const item of list) {
    const b = cleanBoard(item);
    if (!b || urls.has(b.url)) continue;
    urls.add(b.url);
    out.push(b);
  }
  return out.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}

/* ----------------------------- storage ----------------------------- */

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null; // blocked (privacy mode, sandboxed iframe)
  }
}

function readRaw(key: string): string | null {
  try {
    return storage()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function isQuota(e: unknown) {
  if (!(e instanceof DOMException)) return false;
  return (
    e.name === "QuotaExceededError" ||
    e.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
    e.code === 22 ||
    e.code === 1014
  );
}

type WriteResult = { ok: true; trimmed: boolean } | { ok: false; error: string };

/** Write the list; on a full quota retry once without the image lists. */
function writeList(key: string, list: SavedBoard[]): WriteResult {
  const s = storage();
  if (!s) return { ok: false, error: "Saving is blocked in this browser (private mode?)." };
  const put = (boards: SavedBoard[]) => s.setItem(key, JSON.stringify({ v: VERSION, boards }));
  try {
    put(list);
    return { ok: true, trimmed: false };
  } catch (e) {
    if (!isQuota(e)) return { ok: false, error: "Couldn't save boards on this device." };
  }
  try {
    put(list.map((b) => ({ ...b, images: [] })));
    return { ok: true, trimmed: true };
  } catch {
    return {
      ok: false,
      error: "This device's storage is full. Delete a saved board or clear site data, then try again.",
    };
  }
}

/* ------------------------- external store ------------------------- */

const listeners = new Set<() => void>();
const cache = new Map<string, { raw: string | null; list: readonly SavedBoard[] }>();

function emit() {
  listeners.forEach((l) => l());
}

/**
 * One-time move from the old per-name keys into the shared key. Runs when the
 * shared list is missing or empty and old keys exist: merges every old list
 * (deduped by board URL, newest save wins), writes the shared key, and only
 * then removes the old keys, so a board deleted later can't come back.
 */
function migrateLegacy() {
  const s = storage();
  if (!s) return;
  try {
    const legacy: string[] = [];
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i);
      if (k && k.startsWith(LEGACY_PREFIX)) legacy.push(k);
    }
    if (!legacy.length) return;
    if (parse(s.getItem(KEY)).length) return; // shared list already in use: never touch it
    const byUrl = new Map<string, SavedBoard>();
    for (const k of legacy) {
      for (const b of parse(s.getItem(k))) {
        const prev = byUrl.get(b.url);
        if (!prev || b.savedAt > prev.savedAt) byUrl.set(b.url, b);
      }
    }
    const merged = [...byUrl.values()]
      .sort((a, b) => b.savedAt.localeCompare(a.savedAt))
      .slice(0, MAX_SAVED_BOARDS);
    if (merged.length && !writeList(KEY, merged).ok) return; // keep old keys if the write failed
    legacy.forEach((k) => s.removeItem(k));
  } catch {
    /* odd storage: leave everything as it was */
  }
}

let migrated = false;

function snapshot(key: string = KEY): readonly SavedBoard[] {
  if (!migrated && typeof window !== "undefined") {
    migrated = true;
    migrateLegacy();
  }
  const raw = readRaw(key);
  const hit = cache.get(key);
  if (hit && hit.raw === raw) return hit.list;
  const list = raw ? parse(raw) : EMPTY;
  cache.set(key, { raw, list });
  return list;
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  // Other tabs saving/deleting
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === KEY) cb();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", onStorage);
  };
}

const serverSnapshot = () => EMPTY;

/* ------------------------------- API ------------------------------- */

export function listSavedBoards(): readonly SavedBoard[] {
  return snapshot();
}

function newId() {
  try {
    return crypto.randomUUID();
  } catch {
    return `b-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }
}

/**
 * Save (or refresh) a board. Deduped by canonical URL: saving again keeps the
 * id, updates savedAt and replaces the name/images when new ones are given.
 */
export function saveBoard(
  board: { url: string; name?: string; images?: { url: string }[] | string[] }
): SaveResult {
  const parsed = parsePinterestBoard(board.url);
  if (!parsed) return { ok: false, error: "That isn't a Pinterest board link." };
  const key = KEY;
  const list = [...snapshot(key)];
  const at = list.findIndex((b) => b.url === parsed.url);
  const prev = at >= 0 ? list[at] : null;
  const images = cleanImages(board.images);
  const next: SavedBoard = {
    id: prev?.id ?? newId(),
    name: (board.name?.trim() || prev?.name || parsed.label).slice(0, 120),
    url: parsed.url,
    boardId: parsed.label,
    rssUrl: parsed.rssUrl,
    images: images.length ? images : (prev?.images ?? []),
    savedAt: new Date().toISOString(),
  };
  if (at >= 0) list.splice(at, 1);
  if (!prev && list.length >= MAX_SAVED_BOARDS) {
    return { ok: false, error: `You can keep up to ${MAX_SAVED_BOARDS} saved boards. Delete one first.` };
  }
  const res = writeList(key, [next, ...list]);
  emit();
  if (!res.ok) return res;
  return {
    ok: true,
    board: res.trimmed ? { ...next, images: [] } : next,
    updated: Boolean(prev),
    trimmed: res.trimmed,
  };
}

/** Remove a saved board. Returns the removed board (for undo) or null. */
export function deleteSavedBoard(id: string): SavedBoard | null {
  const key = KEY;
  const list = snapshot(key);
  const gone = list.find((b) => b.id === id) ?? null;
  if (!gone) return null;
  const rest = list.filter((b) => b.id !== id);
  const s = storage();
  try {
    if (rest.length) writeList(key, rest);
    else s?.removeItem(key);
  } catch {
    /* removal can't exceed quota; ignore odd storage errors */
  }
  emit();
  return gone;
}

/** Put a deleted board back exactly as it was (undo). */
export function restoreSavedBoard(board: SavedBoard): SaveResult {
  const key = KEY;
  const list = snapshot(key).filter((b) => b.url !== board.url);
  const res = writeList(key, [board, ...list]);
  emit();
  return res.ok ? { ok: true, board, updated: false, trimmed: res.trimmed } : res;
}

const clientSnapshot = () => snapshot();

/** Live list of this device's saved boards (empty on the server and during hydration). */
export function useSavedBoards(): readonly SavedBoard[] {
  return useSyncExternalStore(subscribe, clientSnapshot, serverSnapshot);
}

/* ------------------------ import at save time ------------------------ */

export interface BoardPreview {
  name: string;
  images: { url: string }[];
}

/** Ask our server for the board's title + pins. Never throws; null on failure. */
export async function fetchBoardPreview(url: string, timeoutMs = 9000): Promise<BoardPreview | null> {
  try {
    const res = await fetch(`/api/boards/preview?url=${encodeURIComponent(url)}`, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { name?: unknown; images?: unknown };
    return {
      name: typeof json.name === "string" ? json.name : "",
      images: cleanImages(json.images),
    };
  } catch {
    return null;
  }
}
