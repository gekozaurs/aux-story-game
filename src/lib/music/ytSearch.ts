import "server-only";
import type ytsModule from "yt-search";
import { envFlag, rankCandidates, type TargetTrack, type VideoCandidate } from "./match";

/**
 * Tertiary resolver: yt-search scrapes YouTube's public results page. No quota,
 * but unofficial and can't confirm embeddability. Used when ytmusicapi came up
 * empty or is slow, always before the official API. Off with MUSIC_YTSEARCH_ENABLED=false.
 */

/** Typical scrape: 1.5–3.5s */
const TIMEOUT_MS = 4000;

type Yts = typeof ytsModule;
let ytsPromise: Promise<Yts | null> | undefined;

/**
 * yt-search ships as a browserify bundle: its `require("cheerio")` etc. go through
 * a local `require` parameter the build tracer can't see, so Vercel never shipped
 * them ("Cannot find module 'cheerio'"). Referencing its runtime deps here with
 * plain require() (the CommonJS entry points it actually loads) makes the tracer
 * include them. All of them are in next.config's serverExternalPackages.
 */
function preloadYtSearchDeps(): void {
  /* eslint-disable @typescript-eslint/no-require-imports */
  require("cheerio");
  require("dasu");
  require("async.parallellimit");
  require("jsonpath-plus");
  require("human-time");
  /* eslint-enable @typescript-eslint/no-require-imports */
}

/**
 * Loaded lazily so a broken install in serverless can never crash the route
 * module: a failed load just makes this resolver a miss, leaving cache, ytmusic
 * and the official API untouched. A failed load is retried on the next call.
 */
function loadYts(): Promise<Yts | null> {
  ytsPromise ??= (async () => {
    try {
      preloadYtSearchDeps();
      const mod = await import("yt-search");
      return (mod.default ?? mod) as Yts;
    } catch (err) {
      console.error("[ytSearch] failed to load yt-search:", err);
      ytsPromise = undefined;
      return null;
    }
  })();
  return ytsPromise;
}

export function ytSearchEnabled(): boolean {
  return envFlag("MUSIC_YTSEARCH_ENABLED");
}

export interface YtSearchVideo extends VideoCandidate {
  thumbnail: string;
}

export async function resolveWithYtSearch(target: TargetTrack): Promise<YtSearchVideo[]> {
  const query = `${target.artist} ${target.title}`.trim();
  const yts = await loadYts();
  if (!yts) return [];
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
    // YouTube always lists something; an empty page means we were blocked or it changed
    if (!res.videos?.length) throw new Error("yt-search returned no videos");
    const cands: YtSearchVideo[] = res.videos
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
