import { NextRequest, NextResponse } from "next/server";
import {
  getCachedResolution,
  isYouTubeQuotaExhausted,
  markYouTubeQuotaExhausted,
  storeResolution,
  type Resolver,
} from "@/lib/music/cache";
import { lookupITunes, searchITunes, type ITunesTrack } from "@/lib/music/itunes";
import { cacheKey, norm, primaryArtist, cleanTitle, type TargetTrack } from "@/lib/music/match";
import { resolveWithYouTubeApi, verifyVideos, youtubeApiKey, YouTubeQuotaError } from "@/lib/music/youtube";
import { resolveWithYtMusic, ytMusicEnabled } from "@/lib/music/ytmusic";
import { resolveWithYtSearch, ytSearchEnabled } from "@/lib/music/ytSearch";
import type { ResolveResult } from "@/types/game";

/**
 * GET /api/music/resolve?artist=...&title=...&dur=...&itunesId=...
 *
 * Turns a catalog track into something playable, cheapest source first:
 *   1. Supabase music_resolutions cache        (0 external calls)
 *   2. ytmusicapi (api/ytmusic.py)             (+1 videos.list check if quota allows)
 *   3. YouTube Data API search + videos        (101 units; skipped while quota flag is set)
 *   4. yt-search scrape                        (no quota)
 *   5. iTunes 30s preview, labeled as such
 * YouTube hits (2–4) are cached with up to 4 alternates.
 */

export const maxDuration = 30;

const MAX_ALTS = 4;
const thumb = (id: string) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

type Hit = { videoId: string; alts: string[]; resolver: Resolver };

function json(body: ResolveResult | { source: null; error: string }, status = 200, cache = "no-store") {
  return NextResponse.json(body, { status, headers: { "Cache-Control": cache } });
}

async function quotaAvailable(): Promise<string | null> {
  const key = youtubeApiKey();
  if (!key) return null;
  return (await isYouTubeQuotaExhausted()) ? null : key;
}

async function onQuotaError(e: unknown, where: string) {
  if (e instanceof YouTubeQuotaError) {
    await markYouTubeQuotaExhausted({ where, at: new Date().toISOString() });
    return true;
  }
  return false;
}

/** Tier 2: YouTube Music via the Python function, verified with videos.list when quota allows */
async function tryYtMusic(target: TargetTrack): Promise<Hit | null> {
  if (!ytMusicEnabled()) return null;
  const r = await resolveWithYtMusic(target);
  if (!r) return null;
  const ids = [r.videoId, ...r.candidates.map((c) => c.videoId)].filter(
    (id, i, a) => a.indexOf(id) === i
  );

  const key = await quotaAvailable();
  if (key) {
    try {
      const ok = new Set((await verifyVideos(ids, key)).map((v) => v.videoId));
      const playable = ids.filter((id) => ok.has(id));
      if (!playable.length) return null; // none embeddable: let the next tier look
      return { videoId: playable[0], alts: playable.slice(1, 1 + MAX_ALTS), resolver: "ytmusic" };
    } catch (e) {
      if (!(await onQuotaError(e, "ytmusic-verify"))) console.warn("[music/resolve] verify failed:", e);
      // fall through: accept ytmusic's pick unverified
    }
  }
  return { videoId: ids[0], alts: ids.slice(1, 1 + MAX_ALTS), resolver: "ytmusic" };
}

/** Tier 3: official YouTube Data API */
async function tryYouTubeApi(target: TargetTrack): Promise<Hit | null> {
  const key = await quotaAvailable();
  if (!key) return null;
  try {
    const ranked = await resolveWithYouTubeApi(target, key);
    if (!ranked.length) return null;
    return {
      videoId: ranked[0].videoId,
      alts: ranked.slice(1, 1 + MAX_ALTS).map((v) => v.videoId),
      resolver: "youtube_api",
    };
  } catch (e) {
    if (!(await onQuotaError(e, "search"))) console.warn("[music/resolve] YouTube API failed:", e);
    return null;
  }
}

/** Tier 4: yt-search scrape */
async function tryYtSearch(target: TargetTrack): Promise<Hit | null> {
  if (!ytSearchEnabled()) return null;
  try {
    const ranked = await resolveWithYtSearch(target);
    if (!ranked.length) return null;
    return {
      videoId: ranked[0].videoId,
      alts: ranked.slice(1, 1 + MAX_ALTS).map((v) => v.videoId),
      resolver: "yt_search",
    };
  } catch (e) {
    console.warn("[music/resolve] yt-search failed:", e);
    return null;
  }
}

/** Tier 5: find the iTunes track (by id, else by search) for its 30s preview */
async function findPreview(target: TargetTrack, itunesId: number | null, known: ITunesTrack | null) {
  if (known?.previewUrl) return known;
  try {
    if (itunesId) {
      const t = await lookupITunes(itunesId);
      if (t?.previewUrl) return t;
    }
    const pa = primaryArtist(target.artist);
    const want = norm(cleanTitle(target.title));
    const hits = await searchITunes(`${target.artist} ${target.title}`, { limit: 10 });
    return (
      hits.find(
        (t) =>
          t.previewUrl &&
          norm(t.artist).includes(pa) &&
          norm(cleanTitle(t.title)).includes(want)
      ) ?? null
    );
  } catch (e) {
    console.warn("[music/resolve] iTunes preview lookup failed:", e);
    return null;
  }
}

export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  let artist = (p.get("artist") ?? "").trim().slice(0, 200);
  let title = (p.get("title") ?? "").trim().slice(0, 200);
  let durationSec = Math.max(0, Math.min(3600, Math.round(Number(p.get("dur")) || 0)));
  const idParam = Number(p.get("itunesId"));
  const itunesId = Number.isSafeInteger(idParam) && idParam > 0 ? idParam : null;

  // Only an iTunes id given: fill in the rest from the catalog
  let catalog: ITunesTrack | null = null;
  if ((!artist || !title) && itunesId) {
    catalog = await lookupITunes(itunesId).catch(() => null);
    if (catalog) {
      artist ||= catalog.artist;
      title ||= catalog.title;
      durationSec ||= catalog.durationSec;
    }
  }
  if (!title) return json({ source: null, error: "title (or a valid itunesId) is required" }, 400);

  const target: TargetTrack = { artist, title, durationSec };
  const key = cacheKey(artist, title);

  // 1. Cache
  const cached = await getCachedResolution(key);
  if (cached) {
    return json(
      {
        source: "youtube",
        videoId: cached.video_id,
        altVideoIds: cached.alt_video_ids ?? [],
        resolver: "cache",
        title,
        artist,
        durationSec: durationSec || cached.duration_sec || 0,
        thumbnail: thumb(cached.video_id),
        itunesId: itunesId ?? cached.itunes_id,
      },
      200,
      "public, s-maxage=3600"
    );
  }

  // 2–4. YouTube tiers, in order
  const hit = (await tryYtMusic(target)) ?? (await tryYouTubeApi(target)) ?? (await tryYtSearch(target));
  if (hit) {
    await storeResolution({
      cache_key: key,
      artist,
      title,
      duration_sec: durationSec || null,
      itunes_id: itunesId,
      video_id: hit.videoId,
      alt_video_ids: hit.alts,
      resolver: hit.resolver,
    });
    return json(
      {
        source: "youtube",
        videoId: hit.videoId,
        altVideoIds: hit.alts,
        resolver: hit.resolver,
        title,
        artist,
        durationSec,
        thumbnail: thumb(hit.videoId),
        itunesId,
      },
      200,
      "public, s-maxage=3600"
    );
  }

  // 5. Labeled 30s preview (not cached: the YouTube tiers may recover later)
  const preview = await findPreview(target, itunesId, catalog);
  if (preview?.previewUrl) {
    return json({
      source: "preview",
      previewUrl: preview.previewUrl,
      label: "30s preview",
      resolver: "itunes",
      title,
      artist,
      durationSec: 30,
      thumbnail: preview.artwork,
      itunesId: preview.itunesId,
    });
  }

  return json({ source: null, error: "Couldn't find a playable version of this song" }, 404);
}
