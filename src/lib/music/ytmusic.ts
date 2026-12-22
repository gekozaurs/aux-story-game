import "server-only";
import { envFlag, type TargetTrack, type VideoCandidate } from "./match";

/**
 * Client for the Python function at /api/ytmusic (root api/ytmusic.py on Vercel).
 * Primary resolver. Off with MUSIC_YTMUSIC_ENABLED=false.
 *
 * Endpoint: YTMUSIC_ENDPOINT if set; otherwise on Vercel the production domain
 * (production) or this deployment's URL (preview). Under `next dev` there is no
 * Python runtime, so this tier is skipped unless YTMUSIC_ENDPOINT is set.
 */

/** Warm: ~0.4s. Cold Python function + first visitor-id fetch: ~1.5–3s. Past this, the race moves on. */
const TIMEOUT_MS = 4500;

export interface YtMusicResult {
  videoId: string;
  title: string;
  artist: string;
  durationSec: number;
  candidates: (VideoCandidate & { album?: string | null; thumbnail?: string | null })[];
}

interface RawCandidate {
  videoId?: string;
  title?: string;
  artist?: string;
  album?: string | null;
  durationSec?: number;
  thumbnail?: string | null;
}

export function ytMusicEndpoint(): string | null {
  if (process.env.YTMUSIC_ENDPOINT) return process.env.YTMUSIC_ENDPOINT;
  const host =
    process.env.VERCEL_ENV === "production"
      ? process.env.VERCEL_PROJECT_PRODUCTION_URL
      : process.env.VERCEL_URL;
  return host ? `https://${host}/api/ytmusic` : null;
}

export function ytMusicEnabled(): boolean {
  return envFlag("MUSIC_YTMUSIC_ENABLED") && ytMusicEndpoint() !== null;
}

function requestHeaders(): Record<string, string> {
  const headers: Record<string, string> = { accept: "application/json" };
  if (process.env.YTMUSIC_SHARED_SECRET) headers["x-aux-secret"] = process.env.YTMUSIC_SHARED_SECRET;
  // Preview deployments sit behind Vercel Deployment Protection
  if (process.env.VERCEL_AUTOMATION_BYPASS_SECRET) {
    headers["x-vercel-protection-bypass"] = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
  }
  return headers;
}

/** Both signals: the caller's (race lost / request gone) and our own timeout */
function withDeadline(signal: AbortSignal | undefined, ms: number): AbortSignal {
  const t = AbortSignal.timeout(ms);
  return signal ? AbortSignal.any([signal, t]) : t;
}

/**
 * Fire-and-forget: wake the Python function (cold start + YouTube Music
 * visitor id, ~1–3s) before anyone needs it, so the real resolve is warm.
 */
export async function warmYtMusic(): Promise<number | null> {
  const endpoint = ytMusicEndpoint();
  if (!endpoint || !ytMusicEnabled()) return null;
  const url = new URL(endpoint);
  url.searchParams.set("warm", "1");
  try {
    const res = await fetch(url, { headers: requestHeaders(), signal: AbortSignal.timeout(8000), cache: "no-store" });
    return res.status;
  } catch {
    return null;
  }
}

export class YtMusicHttpError extends Error {
  constructor(public status: number) {
    super(`ytmusic HTTP ${status}`);
    this.name = "YtMusicHttpError";
  }
}

/**
 * null = no match (404). Throws on timeout, abort, auth (401) or upstream
 * failure, so the caller's timings show exactly how the tier ended.
 */
export async function resolveWithYtMusic(target: TargetTrack, signal?: AbortSignal): Promise<YtMusicResult | null> {
  const endpoint = ytMusicEndpoint();
  if (!endpoint) return null;
  const url = new URL(endpoint);
  url.searchParams.set("artist", target.artist);
  url.searchParams.set("title", target.title);
  if (target.durationSec) url.searchParams.set("dur", String(target.durationSec));

  const res = await fetch(url, {
    headers: requestHeaders(),
    signal: withDeadline(signal, TIMEOUT_MS),
    cache: "no-store",
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new YtMusicHttpError(res.status);
  const j = (await res.json()) as {
    videoId?: string;
    title?: string;
    artist?: string;
    durationSec?: number;
    candidates?: RawCandidate[];
  };
  if (!j.videoId) return null;
  return {
    videoId: j.videoId,
    title: j.title ?? target.title,
    artist: j.artist ?? target.artist,
    durationSec: j.durationSec ?? 0,
    candidates: (j.candidates ?? [])
      .filter((c): c is RawCandidate & { videoId: string } => Boolean(c.videoId))
      .map((c) => ({
        videoId: c.videoId,
        title: c.title ?? "",
        channel: c.artist ?? "",
        durationSec: c.durationSec ?? 0,
        album: c.album ?? null,
        thumbnail: c.thumbnail ?? null,
      })),
  };
}

export interface YtMusicSong {
  videoId: string;
  title: string;
  artist: string;
  album: string | null;
  durationSec: number;
  thumbnail: string | null;
  explicit: boolean;
}

/** Search box fallback: well under the overlay's patience, cold starts just miss */
const SEARCH_TIMEOUT_MS = 2500;

/**
 * Free-text "songs" search (GET /api/ytmusic?q=). Used by song search only
 * when iTunes comes up short. Throws on timeout or upstream failure.
 */
export async function searchYtMusic(query: string, signal?: AbortSignal): Promise<YtMusicSong[]> {
  const endpoint = ytMusicEndpoint();
  if (!endpoint) return [];
  const url = new URL(endpoint);
  url.searchParams.set("q", query);
  const res = await fetch(url, {
    headers: requestHeaders(),
    signal: withDeadline(signal, SEARCH_TIMEOUT_MS),
    cache: "no-store",
  });
  if (!res.ok) throw new YtMusicHttpError(res.status);
  const j = (await res.json()) as { results?: (RawCandidate & { explicit?: boolean })[] };
  return (j.results ?? [])
    .filter((c): c is RawCandidate & { videoId: string; explicit?: boolean } => Boolean(c.videoId))
    .map((c) => ({
      videoId: c.videoId,
      title: c.title ?? "",
      artist: c.artist ?? "",
      album: c.album ?? null,
      durationSec: c.durationSec ?? 0,
      thumbnail: c.thumbnail ?? null,
      explicit: Boolean(c.explicit),
    }));
}
