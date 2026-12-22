import { NextRequest, NextResponse } from "next/server";
import { MOCK_TRACKS } from "@/lib/mock";
import { searchSongs } from "@/lib/music/itunes";
import type { TrackResult } from "@/types/game";

/**
 * Song search: iTunes catalog (no key, no quota), with an artist-catalog fallback
 * for songs its search index misses (see searchSongs). Results carry no YouTube id
 * yet (videoId = ""); the picked track goes through /api/music/resolve.
 * Mock tracks are returned only if iTunes itself fails.
 */
export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 100);

  if (q.length < 2) {
    return NextResponse.json({ mock: false, results: [] });
  }

  try {
    const tracks = await searchSongs(q, { limit: 15 });
    const results: TrackResult[] = tracks.map((t) => ({
      videoId: "",
      title: t.title,
      artist: t.artist,
      thumbnail: t.artwork,
      durationSec: t.durationSec,
      album: t.album,
      itunesId: t.itunesId,
      previewUrl: t.previewUrl,
      explicit: t.explicit,
    }));
    return NextResponse.json(
      { mock: false, results },
      { headers: { "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400" } }
    );
  } catch (e) {
    // iTunes down or timed out: keep the game playable with known-good tracks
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
