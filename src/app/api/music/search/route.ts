import { NextRequest, NextResponse } from "next/server";
import { MOCK_TRACKS } from "@/lib/mock";
import { searchSongs } from "@/lib/music/search";
import type { TrackResult } from "@/types/game";

/**
 * Song search: iTunes catalog first (no key, no quota). When it comes up short,
 * iTunes retries and then YouTube Music fill in (see searchSongs). Never the
 * YouTube Data API.
 *
 * iTunes hits carry no YouTube id yet (videoId = ""); the picked track goes
 * through /api/music/resolve. YouTube Music hits already have their video
 * (source "youtube"), so they play directly, with no preview and no itunesId.
 * Mock tracks are returned only if iTunes and YouTube Music both fail.
 */
export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 100);

  if (q.length < 2) {
    return NextResponse.json({ mock: false, results: [] });
  }

  try {
    const { hits, steps, degraded } = await searchSongs(q, { limit: 15 });
    const results: TrackResult[] = hits.map((t) => ({
      videoId: t.source === "ytmusic" ? t.videoId : "",
      title: t.title,
      artist: t.artist,
      thumbnail: t.artwork,
      durationSec: t.durationSec,
      album: t.album,
      itunesId: t.itunesId,
      previewUrl: t.previewUrl,
      explicit: t.explicit,
      ...(t.source === "ytmusic" ? { source: "youtube" as const, altVideoIds: [] } : {}),
    }));
    return NextResponse.json(
      { mock: false, results },
      {
        headers: {
          "Cache-Control": degraded
            ? "public, s-maxage=60"
            : "public, s-maxage=3600, stale-while-revalidate=86400",
          // Which steps ran (itunes, retry, artist, ytmusic): "itunes" alone is the fast path
          "X-Search-Path": steps.join(","),
        },
      }
    );
  } catch (e) {
    // iTunes and YouTube Music both down: keep the game playable with known-good tracks
    const ql = q.toLowerCase();
    const matches = MOCK_TRACKS.filter(
      (t) => t.title.toLowerCase().includes(ql) || t.artist.toLowerCase().includes(ql)
    );
    return NextResponse.json(
      { mock: true, error: String(e), results: matches.length ? matches : MOCK_TRACKS },
      { headers: { "Cache-Control": "no-store" } }
    );
  }
}
