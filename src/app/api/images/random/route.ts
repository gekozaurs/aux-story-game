/* eslint-disable @typescript-eslint/no-explicit-any */

import { NextRequest, NextResponse } from "next/server";
import { MOCK_IMAGES } from "@/lib/mock";

const VIBE_QUERIES: Record<string, string[]> = {
  all: ["winter street", "late night city", "coastal sunset", "moody cafe", "film photography"],
  "late-night-city": ["late night city", "neon street night", "city lights rain"],
  "winter-minimal": ["winter street", "snow minimal", "winter fog"],
  "golden-hour": ["golden hour", "coastal sunset", "sunset silhouette"],
  "indie-film": ["film photography", "moody cafe", "vintage film aesthetic"],
};

const pick = <T,>(arr: T[]) => arr[Math.floor(Math.random() * arr.length)];

async function fromPinterestRss(): Promise<string[]> {
  const feeds = (process.env.PINTEREST_RSS_URLS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (!feeds.length) return [];
  const res = await fetch(pick(feeds), { cache: "no-store" });
  if (!res.ok) return [];
  const xml = await res.text();
  const urls = [...xml.matchAll(/<img[^>]+src="([^"]+)"/g)].map((m) =>
    m[1].replace(/\/\d+x\//, "/736x/")
  );
  return urls;
}

async function fromPinterestApi(): Promise<string[]> {
  const token = process.env.PINTEREST_ACCESS_TOKEN;
  const board = process.env.PINTEREST_BOARD_ID;
  if (!token || !board) return [];
  const res = await fetch(
    `https://api.pinterest.com/v5/boards/${board}/pins?page_size=50`,
    { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" }
  );
  if (!res.ok) return [];
  const json = await res.json();
  return (json.items ?? [])
    .map(
      (p: any) =>
        p.media?.images?.["600x"]?.url ?? p.media?.images?.originals?.url
    )
    .filter(Boolean);
}

async function fromUnsplash(query: string): Promise<string[]> {
  const key = process.env.UNSPLASH_ACCESS_KEY;
  if (!key) return [];
  const u = new URL("https://api.unsplash.com/photos/random");
  u.searchParams.set("orientation", "portrait");
  u.searchParams.set("query", query);
  u.searchParams.set("count", "10");
  u.searchParams.set("client_id", key);
  const res = await fetch(u, { cache: "no-store" });
  if (!res.ok) return [];
  const json = await res.json();
  const arr = Array.isArray(json) ? json : [json];
  return arr.map((p: any) => p.urls?.regular).filter(Boolean);
}

async function fromPexels(query: string): Promise<string[]> {
  const key = process.env.PEXELS_API_KEY;
  if (!key) return [];
  const u = new URL("https://api.pexels.com/v1/search");
  u.searchParams.set("query", query);
  u.searchParams.set("orientation", "portrait");
  u.searchParams.set("per_page", "30");
  u.searchParams.set("page", String(1 + Math.floor(Math.random() * 5)));
  const res = await fetch(u, {
    headers: { Authorization: key },
    cache: "no-store",
  });
  if (!res.ok) return [];
  const json = await res.json();
  return (json.photos ?? []).map((p: any) => p.src?.portrait).filter(Boolean);
}

export async function GET(req: NextRequest) {
  const vibe = req.nextUrl.searchParams.get("vibe") ?? "all";
  const exclude = new Set(
    (req.nextUrl.searchParams.get("exclude") ?? "").split("|").filter(Boolean)
  );
  const query = pick(VIBE_QUERIES[vibe] ?? VIBE_QUERIES.all);

  // Adapter chain: Pinterest RSS -> Pinterest API -> Unsplash -> Pexels -> built-in
  const adapters: { name: string; run: () => Promise<string[]> }[] = [
    { name: "pinterest-rss", run: fromPinterestRss },
    { name: "pinterest-api", run: fromPinterestApi },
    { name: "unsplash", run: () => fromUnsplash(query) },
    { name: "pexels", run: () => fromPexels(query) },
  ];

  for (const a of adapters) {
    try {
      const urls = (await a.run()).filter((u) => !exclude.has(u));
      if (urls.length) {
        return NextResponse.json({ url: pick(urls), source: a.name });
      }
    } catch {
      /* try next adapter */
    }
  }

  const fresh = MOCK_IMAGES.filter((u) => !exclude.has(u));
  return NextResponse.json({
    url: pick(fresh.length ? fresh : MOCK_IMAGES),
    source: "builtin",
  });
}