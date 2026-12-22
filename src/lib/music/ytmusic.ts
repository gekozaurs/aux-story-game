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

const TIMEOUT_MS = 7000;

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

/** Returns null on any failure (blocked, no match, timeout) so the caller falls through. */
export async function resolveWithYtMusic(target: TargetTrack): Promise<YtMusicResult | null> {
  const endpoint = ytMusicEndpoint();
  if (!endpoint) return null;
  const url = new URL(endpoint);
  url.searchParams.set("artist", target.artist);
  url.searchParams.set("title", target.title);
  if (target.durationSec) url.searchParams.set("dur", String(target.durationSec));

  const headers: Record<string, string> = { accept: "application/json" };
  if (process.env.YTMUSIC_SHARED_SECRET) headers["x-aux-secret"] = process.env.YTMUSIC_SHARED_SECRET;
  // Preview deployments sit behind Vercel Deployment Protection
  if (process.env.VERCEL_AUTOMATION_BYPASS_SECRET) {
    headers["x-vercel-protection-bypass"] = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
  }

  try {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
    if (!res.ok) return null;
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
  } catch {
    return null;
  }
}
