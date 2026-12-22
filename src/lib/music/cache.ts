import "server-only";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";

/**
 * Supabase-backed music cache + flags. Every helper degrades to a no-op/miss
 * when the service role key isn't configured or the tables don't exist yet.
 */

export type Resolver = "ytmusic" | "youtube_api" | "yt_search";

export interface CachedResolution {
  cache_key: string;
  artist: string;
  title: string;
  duration_sec: number | null;
  itunes_id: number | null;
  video_id: string;
  alt_video_ids: string[];
  resolver: Resolver;
  resolved_at: string;
  expires_at: string;
}

const DAY_MS = 86_400_000;

/** TTL in days, from MUSIC_CACHE_TTL_DAYS, clamped to 1..30 (the table enforces ≤ 30). */
function ttlDays(): number {
  const n = Number(process.env.MUSIC_CACHE_TTL_DAYS);
  return Number.isFinite(n) && n > 0 ? Math.min(30, Math.max(1, Math.floor(n))) : 30;
}

export async function getCachedResolution(key: string): Promise<CachedResolution | null> {
  const db = getSupabaseAdmin();
  if (!db) return null;
  const { data, error } = await db
    .from("music_resolutions")
    .select("*")
    .eq("cache_key", key)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  if (error) {
    console.warn("[music/cache] read failed:", error.message);
    return null;
  }
  return (data as CachedResolution | null) ?? null;
}

export async function storeResolution(
  row: Omit<CachedResolution, "resolved_at" | "expires_at">
): Promise<void> {
  const db = getSupabaseAdmin();
  if (!db) return;
  const now = Date.now();
  const { error } = await db.from("music_resolutions").upsert(
    {
      ...row,
      alt_video_ids: row.alt_video_ids.slice(0, 10),
      resolved_at: new Date(now).toISOString(),
      expires_at: new Date(now + ttlDays() * DAY_MS).toISOString(),
    },
    { onConflict: "cache_key" }
  );
  if (error) console.warn("[music/cache] write failed:", error.message);
}

/* ---------------------------------- flags --------------------------------- */

export const YT_QUOTA_FLAG = "yt_quota_exhausted";

const TZ = "America/Los_Angeles";

/** Next 00:00 in America/Los_Angeles (when the YouTube Data API quota resets), DST-aware. */
export function nextPacificMidnight(now = new Date()): Date {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: TZ, year: "numeric", month: "numeric", day: "numeric" })
      .formatToParts(now)
      .map((p) => [p.type, p.value])
  );
  const hourFmt = new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", hourCycle: "h23" });
  // Pacific midnight is 07:00 UTC (PDT) or 08:00 UTC (PST)
  for (const utcHour of [7, 8]) {
    const c = new Date(Date.UTC(+parts.year, +parts.month - 1, +parts.day + 1, utcHour));
    if (Number(hourFmt.format(c)) === 0) return c;
  }
  return new Date(now.getTime() + DAY_MS);
}

/** Short in-memory memo so a warm function doesn't hit the DB for every resolve */
const memo = new Map<string, { active: boolean; until: number }>();
const MEMO_MS = 60_000;

export async function isFlagActive(flag: string): Promise<boolean> {
  const m = memo.get(flag);
  if (m && Date.now() < m.until) return m.active;
  const db = getSupabaseAdmin();
  if (!db) return false;
  const { data, error } = await db
    .from("music_flags")
    .select("active_until")
    .eq("flag", flag)
    .maybeSingle();
  if (error) {
    console.warn("[music/cache] flag read failed:", error.message);
    return false;
  }
  const activeUntil = data?.active_until ? Date.parse(data.active_until as string) : 0;
  const active = activeUntil > Date.now();
  memo.set(flag, {
    active,
    until: Date.now() + (active ? Math.min(MEMO_MS, activeUntil - Date.now()) : MEMO_MS),
  });
  return active;
}

export async function setFlag(flag: string, activeUntil: Date, detail: Record<string, unknown> = {}) {
  memo.set(flag, { active: true, until: Math.min(Date.now() + MEMO_MS, activeUntil.getTime()) });
  const db = getSupabaseAdmin();
  if (!db) return;
  const { error } = await db.from("music_flags").upsert(
    {
      flag,
      active_until: activeUntil.toISOString(),
      detail,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "flag" }
  );
  if (error) console.warn("[music/cache] flag write failed:", error.message);
}

export const isYouTubeQuotaExhausted = () => isFlagActive(YT_QUOTA_FLAG);

export const markYouTubeQuotaExhausted = (detail: Record<string, unknown> = {}) =>
  setFlag(YT_QUOTA_FLAG, nextPacificMidnight(), detail);
