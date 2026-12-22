import "server-only";
import { decodeEntities, rankCandidates, type TargetTrack, type VideoCandidate } from "./match";

/**
 * Official YouTube Data API v3.
 *  - search.list  (100 quota units) finds candidates
 *  - videos.list  (1 unit per call, up to 50 ids) verifies them:
 *      embeddable, public, not age-restricted, duration close to the catalog
 * A 403 with reason quotaExceeded throws YouTubeQuotaError so the caller can
 * flag the quota as spent until midnight Pacific.
 */

export class YouTubeQuotaError extends Error {
  constructor(message = "YouTube Data API quota exceeded") {
    super(message);
    this.name = "YouTubeQuotaError";
  }
}

export interface VerifiedVideo extends VideoCandidate {
  thumbnail: string;
}

/** Typical call: 150–600ms. A slow one loses the race to yt-search anyway. */
const TIMEOUT_MS = 3000;
const API = "https://www.googleapis.com/youtube/v3";

export function youtubeApiKey(): string | null {
  return process.env.YOUTUBE_API_KEY || null;
}

function parseISODuration(iso: string): number {
  const m = iso.match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!m) return 0;
  return +(m[1] ?? 0) * 86400 + +(m[2] ?? 0) * 3600 + +(m[3] ?? 0) * 60 + +(m[4] ?? 0);
}

interface ApiError {
  error?: { code?: number; message?: string; errors?: { reason?: string }[] };
}

async function call<T>(path: string, params: Record<string, string>, key: string, signal?: AbortSignal): Promise<T> {
  const url = new URL(`${API}/${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  url.searchParams.set("key", key);
  const t = AbortSignal.timeout(TIMEOUT_MS);
  const res = await fetch(url, { signal: signal ? AbortSignal.any([signal, t]) : t, cache: "no-store" });
  if (res.ok) return (await res.json()) as T;

  const body = (await res.json().catch(() => ({}))) as ApiError;
  const reasons = body.error?.errors?.map((e) => e.reason) ?? [];
  if (res.status === 403 && (reasons.includes("quotaExceeded") || reasons.includes("dailyLimitExceeded"))) {
    throw new YouTubeQuotaError(body.error?.message);
  }
  throw new Error(`YouTube ${path} ${res.status}${reasons.length ? ` (${reasons.join(",")})` : ""}`);
}

interface VideosResponse {
  items?: {
    id: string;
    snippet?: {
      title?: string;
      channelTitle?: string;
      liveBroadcastContent?: string;
      thumbnails?: Record<string, { url: string }>;
    };
    contentDetails?: { duration?: string; contentRating?: { ytRating?: string } };
    status?: { embeddable?: boolean; privacyStatus?: string; uploadStatus?: string };
  }[];
}

/**
 * videos.list for up to 50 ids (1 unit). Returns only playable videos,
 * in the order the ids were given.
 */
export async function verifyVideos(ids: string[], key: string, signal?: AbortSignal): Promise<VerifiedVideo[]> {
  const unique = [...new Set(ids.filter(Boolean))].slice(0, 50);
  if (!unique.length) return [];
  const json = await call<VideosResponse>(
    "videos",
    { part: "snippet,contentDetails,status", id: unique.join(","), maxResults: "50" },
    key,
    signal
  );
  const byId = new Map<string, VerifiedVideo>();
  for (const v of json.items ?? []) {
    if (v.status?.embeddable !== true) continue;
    if (v.status?.privacyStatus !== "public") continue;
    if (v.contentDetails?.contentRating?.ytRating === "ytAgeRestricted") continue;
    if (v.snippet?.liveBroadcastContent && v.snippet.liveBroadcastContent !== "none") continue;
    const t = v.snippet?.thumbnails;
    byId.set(v.id, {
      videoId: v.id,
      title: decodeEntities(v.snippet?.title ?? ""),
      channel: decodeEntities(v.snippet?.channelTitle ?? ""),
      durationSec: parseISODuration(v.contentDetails?.duration ?? ""),
      thumbnail: t?.high?.url ?? t?.medium?.url ?? `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`,
    });
  }
  return unique.map((id) => byId.get(id)).filter((v): v is VerifiedVideo => Boolean(v));
}

interface SearchResponse {
  items?: { id?: { videoId?: string } }[];
}

/** search.list + videos.list (101 units). Ranked best-first; empty if nothing fits. */
export async function resolveWithYouTubeApi(
  target: TargetTrack,
  key: string,
  signal?: AbortSignal
): Promise<VerifiedVideo[]> {
  const q = `${target.artist} ${target.title}`.trim();
  const search = await call<SearchResponse>(
    "search",
    {
      part: "snippet",
      type: "video",
      videoCategoryId: "10", // Music
      videoEmbeddable: "true",
      videoSyndicated: "true", // playable outside youtube.com
      maxResults: "10",
      q,
    },
    key,
    signal
  );
  const ids = (search.items ?? []).map((i) => i.id?.videoId).filter((id): id is string => Boolean(id));
  if (!ids.length) return [];
  const verified = await verifyVideos(ids, key, signal);
  return rankCandidates(verified, target);
}
