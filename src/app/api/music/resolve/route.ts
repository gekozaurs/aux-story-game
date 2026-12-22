import { after, NextRequest, NextResponse } from "next/server";
import {
  getCachedResolution,
  isYouTubeQuotaExhausted,
  markYouTubeQuotaExhausted,
  storeResolution,
  type Resolver,
} from "@/lib/music/cache";
import { lookupITunes, searchITunes, type ITunesTrack } from "@/lib/music/itunes";
import { cacheKey, cleanTitle, envFlag, norm, primaryArtist, sameLength, type TargetTrack } from "@/lib/music/match";
import { TierTimings, withTimeout, type TierOutcome } from "@/lib/music/timing";
import { resolveWithYouTubeApi, verifyVideos, youtubeApiKey, YouTubeQuotaError } from "@/lib/music/youtube";
import { resolveWithYtMusic, warmYtMusic, ytMusicEnabled } from "@/lib/music/ytmusic";
import { resolveWithYtSearch, ytSearchEnabled } from "@/lib/music/ytSearch";
import type { ResolveResult } from "@/types/game";

/**
 * GET /api/music/resolve?artist=...&title=...&dur=...&itunesId=...
 * GET /api/music/resolve?warm=1   (wakes the ytmusic function; sent when a round starts)
 *
 * Turns a catalog track into something playable, as fast as possible:
 *
 *   0. in-memory memo + in-flight dedupe   (same song picked twice on a warm instance)
 *   1. Supabase music_resolutions cache    (if it isn't back in CACHE_HEAD_START_MS, the race starts anyway)
 *   2. The YouTube tiers, first good hit wins, losers are aborted:
 *        t=0              ytmusic (free; songs, then videos)
 *        ytmusic misses → yt-search (free)
 *        t=HEDGE_MS       yt-search joins if ytmusic is still thinking (free)
 *        both miss      → YouTube Data API search (101 units), never before.
 *                         Off with MUSIC_YOUTUBE_SEARCH_ENABLED=false
 *        t=RACE_BUDGET_MS give up on YouTube
 *   3. iTunes 30s preview (looked up in parallel from HEDGE_MS, so it's ready on fallthrough)
 *
 * A miss where a tier failed (timeout, block) rather than answered "no match"
 * is marked `retryable` and not memoized, so the client can try once more.
 *
 * Every response carries `X-Resolver` (which tier answered) and `Server-Timing`
 * (per-tier duration + outcome), and logs one line with the same numbers.
 */

export const maxDuration = 15;

const MAX_ALTS = 4;
const CACHE_TIMEOUT_MS = 1500;
const CACHE_HEAD_START_MS = 350;
const QUOTA_FLAG_TIMEOUT_MS = 800;
const VERIFY_TIMEOUT_MS = 1500;
const HEDGE_MS = 1500;
/** ytmusic's 4.5s and yt-search's 1.5s + 4s both fit, plus one Data API search */
const RACE_BUDGET_MS = 7000;
const PREVIEW_TIMEOUT_MS = 3000;

const thumb = (id: string) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

type Hit = { videoId: string; alts: string[]; resolver: Resolver };
/** `retryable`: a tier failed, so a miss isn't final */
type RaceResult = { hit: Hit | null; retryable: boolean };
type Body = ResolveResult | { source: null; error: string; retryable?: boolean };
interface Outcome {
  body: Body;
  status: number;
  resolver: string;
  cache: string;
}

/* ------------------------------- memo layer ------------------------------- */
// Per warm instance: the same song picked by two players (or re-picked) skips
// every tier, and concurrent identical requests share one resolve.
const MEMO_MAX = 300;
const MEMO_HIT_MS = 15 * 60_000;
const MEMO_MISS_MS = 60_000;
const memo = new Map<string, { until: number; outcome: Outcome }>();
const inflight = new Map<string, Promise<Outcome>>();

function memoGet(key: string): Outcome | null {
  const m = memo.get(key);
  if (!m) return null;
  if (Date.now() > m.until) {
    memo.delete(key);
    return null;
  }
  memo.delete(key); // LRU: re-insert as newest
  memo.set(key, m);
  return m.outcome;
}

function memoSet(key: string, outcome: Outcome) {
  if (outcome.status >= 500 || ("retryable" in outcome.body && outcome.body.retryable)) return;
  memo.set(key, { until: Date.now() + (outcome.body.source === "youtube" ? MEMO_HIT_MS : MEMO_MISS_MS), outcome });
  while (memo.size > MEMO_MAX) memo.delete(memo.keys().next().value as string);
}

/* --------------------------------- tiers ---------------------------------- */

async function onQuotaError(e: unknown, where: string) {
  if (e instanceof YouTubeQuotaError) {
    await markYouTubeQuotaExhausted({ where, at: new Date().toISOString() });
    return true;
  }
  return false;
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((res) => {
    const id = setTimeout(res, ms);
    signal.addEventListener("abort", () => (clearTimeout(id), res()), { once: true });
  });

/**
 * The YouTube tiers (see the header comment). Resolves with the first hit, or
 * a null hit when every tier missed or the budget ran out.
 */
function raceYouTube(target: TargetTrack, t: TierTimings, outer: AbortSignal, onSlow: () => void): Promise<RaceResult> {
  const ctrl = new AbortController();
  const signal = AbortSignal.any([ctrl.signal, outer]);
  const apiKey = youtubeApiKey();
  const apiSearch = apiKey !== null && envFlag("MUSIC_YOUTUBE_SEARCH_ENABLED");

  // Quota flag (DB, memoized 60s) in parallel with ytmusic; a slow read counts as "quota available"
  const quotaKey: Promise<string | null> = apiKey
    ? t
        .time(
          "quota",
          () => withTimeout(isYouTubeQuotaExhausted(), QUOTA_FLAG_TIMEOUT_MS, "quota flag"),
          (spent) => (spent ? "hit" : "miss")
        )
        .then((spent) => (spent ? null : apiKey))
        .catch(() => apiKey)
    : Promise.resolve(null);

  return new Promise<RaceResult>((resolve) => {
    let settled = false;
    /** A free tier failed (rather than answering "no match") */
    let failed = false;
    const started = new Set<Resolver>();
    const missed = new Set<Resolver>();
    const timers: ReturnType<typeof setTimeout>[] = [];

    const finish = (hit: Hit | null, retryable = false) => {
      if (settled) return;
      settled = true;
      timers.forEach(clearTimeout);
      ctrl.abort();
      resolve({ hit, retryable });
    };
    outer.addEventListener("abort", () => finish(null), { once: true });

    const launch = (name: Resolver, run: () => Promise<Hit | null>) => {
      if (settled || started.has(name)) return;
      started.add(name);
      t.time(name, run, (h) => (h ? "hit" : "miss"))
        .catch(() => {
          failed = true; // already recorded (timeout / error / aborted)
          return null;
        })
        .then((hit) => {
          if (hit) return finish(hit);
          missed.add(name);
          next();
        });
    };

    /** A tier is out (missed, failed or disabled): move on to the next one */
    const next = () => {
      if (settled) return;
      onSlow();
      if (ytMusicEnabled() && !missed.has("ytmusic")) return; // the HEDGE_MS timer covers a slow one
      startYtSearch();
      if (ytSearchEnabled() && !missed.has("yt_search")) return;
      void startApi();
    };

    const startYtSearch = () => {
      if (!ytSearchEnabled()) return;
      launch("yt_search", async () => {
        const ranked = await resolveWithYtSearch(target);
        if (!ranked.length) return null;
        return {
          videoId: ranked[0].videoId,
          alts: ranked.slice(1, 1 + MAX_ALTS).map((v) => v.videoId),
          resolver: "yt_search",
        };
      });
    };

    /** Last resort: every free tier is out. Its answer is final. */
    const startApi = async () => {
      if (started.has("youtube_api")) return;
      started.add("youtube_api");
      const key = apiSearch ? await quotaKey : null;
      if (settled) return;
      if (!key) {
        t.skip("youtube_api", !apiKey ? "no key" : apiSearch ? "quota spent" : "search disabled");
        return finish(null, failed);
      }
      try {
        const ranked = await t.time(
          "youtube_api",
          () => resolveWithYouTubeApi(target, key, signal),
          (r) => (r.length ? "hit" : "miss")
        );
        if (!ranked.length) return finish(null);
        finish({
          videoId: ranked[0].videoId,
          alts: ranked.slice(1, 1 + MAX_ALTS).map((v) => v.videoId),
          resolver: "youtube_api",
        });
      } catch (e) {
        // Quota spent: a retry can still help if a free tier had failed
        finish(null, (await onQuotaError(e, "search")) ? failed : true);
      }
    };

    if (ytMusicEnabled()) {
      launch("ytmusic", async () => {
        const r = await resolveWithYtMusic(target, signal);
        if (!r) return null;
        const ids = [r.videoId, ...r.candidates.map((c) => c.videoId)].filter((id, i, a) => a.indexOf(id) === i);
        // Verify embeddability (1 unit) when quota allows, but never wait long for it
        const key = await quotaKey;
        if (key) {
          try {
            const ok = new Set(
              (
                await t.time("verify", () => withTimeout(verifyVideos(ids, key, signal), VERIFY_TIMEOUT_MS, "verify"))
              ).map((v) => v.videoId)
            );
            const playable = ids.filter((id) => ok.has(id));
            if (!playable.length) return null; // none embeddable: let the other tiers look
            return { videoId: playable[0], alts: playable.slice(1, 1 + MAX_ALTS), resolver: "ytmusic" };
          } catch (e) {
            await onQuotaError(e, "ytmusic-verify");
            // slow / failed verify: accept ytmusic's pick unverified (the player tries the alts)
          }
        }
        return { videoId: ids[0], alts: ids.slice(1, 1 + MAX_ALTS), resolver: "ytmusic" };
      });
      timers.push(
        setTimeout(() => {
          onSlow();
          startYtSearch();
        }, HEDGE_MS)
      );
    } else {
      t.skip("ytmusic", "disabled / no endpoint");
      next();
    }
    if (!ytSearchEnabled()) t.skip("yt_search", "disabled");

    timers.push(setTimeout(() => finish(null, true), RACE_BUDGET_MS));
  });
}

/** Tier 3: the iTunes track (by id, else by search) for its 30s preview */
async function findPreview(target: TargetTrack, itunesId: number | null): Promise<ITunesTrack | null> {
  if (itunesId) {
    const t = await lookupITunes(itunesId);
    if (t?.previewUrl) return t;
  }
  const pa = primaryArtist(target.artist);
  const want = norm(cleanTitle(target.title));
  const hits = await searchITunes(`${target.artist} ${target.title}`, { limit: 10 });
  return (
    hits.find(
      (t) => t.previewUrl && norm(t.artist).includes(pa) && norm(cleanTitle(t.title)).includes(want)
    ) ?? null
  );
}

/* --------------------------------- handler -------------------------------- */

function respond(o: Outcome, t: TierTimings) {
  return NextResponse.json(o.body, {
    status: o.status,
    headers: {
      "Cache-Control": o.cache,
      "X-Resolver": o.resolver,
      "Server-Timing": t.header(),
    },
  });
}

function fromCache(
  c: NonNullable<Awaited<ReturnType<typeof getCachedResolution>>>,
  target: TargetTrack,
  itunesId: number | null
): Outcome {
  return {
    status: 200,
    resolver: "cache",
    cache: "public, s-maxage=3600",
    body: {
      source: "youtube",
      videoId: c.video_id,
      altVideoIds: c.alt_video_ids ?? [],
      resolver: "cache",
      title: target.title,
      artist: target.artist,
      durationSec: target.durationSec || c.duration_sec || 0,
      thumbnail: thumb(c.video_id),
      itunesId: itunesId ?? c.itunes_id,
    },
  };
}

async function resolve(
  target: TargetTrack,
  key: string,
  itunesId: number | null,
  catalog: ITunesTrack | null,
  t: TierTimings
): Promise<Outcome> {
  const race = new AbortController();
  const signal = race.signal;

  // The preview is cheap: look it up early so a YouTube miss falls through instantly
  let previewP: Promise<ITunesTrack | null> | null = null;
  const startPreview = (): Promise<ITunesTrack | null> =>
    (previewP ??= catalog?.previewUrl
      ? Promise.resolve(catalog)
      : t
          .time("itunes", () => withTimeout(findPreview(target, itunesId), PREVIEW_TIMEOUT_MS, "itunes"))
          .catch(() => null));

  // 1. Cache, with a short head start before the race begins in parallel
  const cacheStart = performance.now();
  const cacheP = withTimeout(getCachedResolution(key), CACHE_TIMEOUT_MS, "cache")
    .then((row) => {
      // Same name, other length (an unlabeled edit or live take): match it afresh
      const c = row && sameLength(target.durationSec, row.duration_sec) ? row : null;
      t.record("cache", performance.now() - cacheStart, c ? "hit" : "miss");
      return c;
    })
    .catch((e) => {
      t.record("cache", performance.now() - cacheStart, (e as Error).name === "TimeoutError" ? "timeout" : "error");
      return null;
    });
  const early = await Promise.race([cacheP, sleep(CACHE_HEAD_START_MS, signal).then(() => undefined)]);
  if (early) return fromCache(early, target, itunesId);

  // 2. YouTube race (cache may still answer first)
  let raceP: Promise<RaceResult> | null = null;
  const startRace = () => (raceP ??= raceYouTube(target, t, signal, startPreview));
  if (early === undefined) startRace(); // cache is slow: don't wait on it
  const cached = await cacheP;
  if (cached) {
    race.abort();
    return fromCache(cached, target, itunesId);
  }
  const { hit, retryable } = await startRace();

  if (hit) {
    // Persist after the response is sent (never blocks the player)
    after(() =>
      storeResolution({
        cache_key: key,
        artist: target.artist,
        title: target.title,
        duration_sec: target.durationSec || null,
        itunes_id: itunesId,
        video_id: hit.videoId,
        alt_video_ids: hit.alts,
        resolver: hit.resolver,
      })
    );
    return {
      status: 200,
      resolver: hit.resolver,
      cache: "public, s-maxage=3600",
      body: {
        source: "youtube",
        videoId: hit.videoId,
        altVideoIds: hit.alts,
        resolver: hit.resolver,
        title: target.title,
        artist: target.artist,
        durationSec: target.durationSec ?? 0,
        thumbnail: thumb(hit.videoId),
        itunesId,
      },
    };
  }

  // 3. Labeled 30s preview (not cached: the YouTube tiers may recover later)
  const preview = await startPreview();
  if (preview?.previewUrl) {
    return {
      status: 200,
      resolver: "itunes",
      cache: "no-store",
      body: {
        source: "preview",
        previewUrl: preview.previewUrl,
        label: "30s preview",
        resolver: "itunes",
        title: target.title,
        artist: target.artist,
        durationSec: 30,
        thumbnail: preview.artwork,
        itunesId: preview.itunesId,
        retryable,
      },
    };
  }

  return {
    status: 404,
    resolver: "none",
    cache: "no-store",
    body: { source: null, error: "Couldn't find a playable version of this song", retryable },
  };
}

export async function GET(req: NextRequest) {
  const t = new TierTimings();
  const p = req.nextUrl.searchParams;

  if (p.get("warm")) {
    after(async () => {
      const status = await warmYtMusic();
      console.info(`[music/resolve] warm ytmusic → ${status ?? "skipped"} in ${t.elapsed()}ms`);
    });
    return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store", "X-Resolver": "warm" } });
  }

  let artist = (p.get("artist") ?? "").trim().slice(0, 200);
  let title = (p.get("title") ?? "").trim().slice(0, 200);
  let durationSec = Math.max(0, Math.min(3600, Math.round(Number(p.get("dur")) || 0)));
  const idParam = Number(p.get("itunesId"));
  const itunesId = Number.isSafeInteger(idParam) && idParam > 0 ? idParam : null;

  // Only an iTunes id given: fill in the rest from the catalog
  let catalog: ITunesTrack | null = null;
  if ((!artist || !title) && itunesId) {
    catalog = await t
      .time("catalog", () => lookupITunes(itunesId))
      .catch(() => null);
    if (catalog) {
      artist ||= catalog.artist;
      title ||= catalog.title;
      durationSec ||= catalog.durationSec;
    }
  }
  if (!title) {
    const o: Outcome = {
      status: 400,
      resolver: "none",
      cache: "no-store",
      body: { source: null, error: "title (or a valid itunesId) is required" },
    };
    return respond(o, t);
  }

  const target: TargetTrack = { artist, title, durationSec };
  const key = cacheKey(artist, title);

  // 0. Memo / shared in-flight resolve (per length, like the cache check)
  const memoKey = `${key}|${durationSec}`;
  const memoed = memoGet(memoKey);
  if (memoed) {
    t.record("memo", 0, "hit");
    t.log(key, memoed.resolver);
    return respond({ ...memoed, resolver: `memo:${memoed.resolver}` }, t);
  }
  const shared = inflight.get(memoKey);
  let outcome: Outcome;
  if (shared) {
    const start = performance.now();
    outcome = await shared;
    t.record("inflight", performance.now() - start, "shared" satisfies TierOutcome);
  } else {
    // Not tied to req.signal: a player who re-picks mid-resolve still warms the
    // cache for everyone else, and a shared in-flight resolve never dies with its first caller
    const run = resolve(target, key, itunesId, catalog, t).finally(() => inflight.delete(memoKey));
    inflight.set(memoKey, run);
    outcome = await run;
    memoSet(memoKey, outcome);
  }

  t.log(key, outcome.resolver);
  return respond(outcome, t);
}
