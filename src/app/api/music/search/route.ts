/* eslint-disable @typescript-eslint/no-explicit-any */

import { NextRequest, NextResponse } from "next/server";
import { MOCK_TRACKS } from "@/lib/mock";
import type { TrackResult } from "@/types/game";

function parseISODuration(iso: string): number {
  const m = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!m) return 0;
  return (+(m[1] ?? 0)) * 3600 + (+(m[2] ?? 0)) * 60 + +(m[3] ?? 0);
}

function decode(s: string) {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim();
  const key = process.env.YOUTUBE_API_KEY;

  // Mock fallback
  if (!key) {
    const ql = q.toLowerCase();
    const results = ql
      ? MOCK_TRACKS.filter(
          (t) =>
            t.title.toLowerCase().includes(ql) ||
            t.artist.toLowerCase().includes(ql)
        )
      : MOCK_TRACKS;
    return NextResponse.json({
      mock: true,
      results: results.length ? results : MOCK_TRACKS,
    });
  }

  if (!q) return NextResponse.json({ mock: false, results: [] });

  try {
    const searchUrl = new URL("https://www.googleapis.com/youtube/v3/search");
    searchUrl.searchParams.set("part", "snippet");
    searchUrl.searchParams.set("type", "video");
    searchUrl.searchParams.set("videoCategoryId", "10"); // Music
    searchUrl.searchParams.set("videoEmbeddable", "true");
    searchUrl.searchParams.set("maxResults", "10");
    searchUrl.searchParams.set("q", q);
    searchUrl.searchParams.set("key", key);

    const sRes = await fetch(searchUrl);
    if (!sRes.ok) throw new Error(`YouTube search ${sRes.status}`);
    const sJson = await sRes.json();
    const ids: string[] = (sJson.items ?? [])
      .map((i: any) => i.id?.videoId)
      .filter(Boolean);
    if (!ids.length) return NextResponse.json({ mock: false, results: [] });

    const vUrl = new URL("https://www.googleapis.com/youtube/v3/videos");
    vUrl.searchParams.set("part", "contentDetails,snippet");
    vUrl.searchParams.set("id", ids.join(","));
    vUrl.searchParams.set("key", key);
    const vRes = await fetch(vUrl);
    if (!vRes.ok) throw new Error(`YouTube videos ${vRes.status}`);
    const vJson = await vRes.json();

    const results: TrackResult[] = (vJson.items ?? []).map((v: any) => ({
      videoId: v.id,
      title: decode(v.snippet.title),
      artist: decode(v.snippet.channelTitle).replace(/ - Topic$/, ""),
      thumbnail:
        v.snippet.thumbnails?.high?.url ??
        v.snippet.thumbnails?.medium?.url ??
        `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`,
      durationSec: parseISODuration(v.contentDetails.duration),
    }));

    return NextResponse.json({ mock: false, results });
  } catch (e) {
    // If the API fails (quota, etc.) fall back to mocks so the game stays playable
    return NextResponse.json({
      mock: true,
      error: String(e),
      results: MOCK_TRACKS,
    });
  }
}