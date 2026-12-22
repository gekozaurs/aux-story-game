import "server-only";
import yts from "yt-search";
import { envFlag, rankCandidates, type TargetTrack, type VideoCandidate } from "./match";

/**
 * Tertiary resolver: yt-search scrapes YouTube's public results page. No quota,
 * but unofficial and can't confirm embeddability. Used only when ytmusicapi and
 * the official API both came up empty. Off with MUSIC_YTSEARCH_ENABLED=false.
 */

/** Typical scrape: 1.5–3.5s */
const TIMEOUT_MS = 5000;

export function ytSearchEnabled(): boolean {
  return envFlag("MUSIC_YTSEARCH_ENABLED");
}

export interface YtSearchVideo extends VideoCandidate {
  thumbnail: string;
}

export async function resolveWithYtSearch(target: TargetTrack): Promise<YtSearchVideo[]> {
  const query = `${target.artist} ${target.title}`.trim();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const e = new Error(`yt-search timed out after ${TIMEOUT_MS}ms`);
      e.name = "TimeoutError";
      reject(e);
    }, TIMEOUT_MS);
  });
  try {
    const res = await Promise.race([yts({ query, pages: 1 }), timeout]);
    const cands: YtSearchVideo[] = (res.videos ?? [])
      .slice(0, 15)
      .filter((v) => v.seconds > 0) // drops live streams / premieres
      .map((v) => ({
        videoId: v.videoId,
        title: v.title,
        channel: v.author?.name ?? "",
        durationSec: v.seconds,
        thumbnail: v.thumbnail || `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`,
      }));
    return rankCandidates(cands, target);
  } finally {
    clearTimeout(timer);
  }
}
