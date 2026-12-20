/* eslint-disable @typescript-eslint/no-explicit-any */

import { NextRequest, NextResponse } from "next/server";
import { MOCK_IMAGES } from "@/lib/mock";
import { parsePinterestBoard } from "@/lib/pinterest";
import { shuffle } from "@/lib/utils";
import { MAX_BOARDS } from "@/types/game";

const VIBE_QUERIES: Record<string, string[]> = {
  all: ["winter street", "late night city", "coastal sunset", "moody cafe", "film photography"],
  "late-night-city": ["late night city", "neon street night", "city lights rain"],
  "winter-minimal": ["winter street", "snow minimal", "winter fog"],
  "golden-hour": ["golden hour", "coastal sunset", "sunset silhouette"],
  "indie-film": ["film photography", "moody cafe", "vintage film aesthetic"],
};

const pick = <T,>(arr: T[]) => arr[Math.floor(Math.random() * arr.length)];

const NO_STORE: RequestInit = {
  cache: "no-store",
  headers: {
    "Cache-Control": "no-cache",
    // Pinterest serves an empty page to some non-browser user agents
    "User-Agent":
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
  },
};

function decodeEntities(s: string) {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}

/** All pin images in one RSS feed, upgraded to the 736px size */
async function pinsFromRss(rssUrl: string): Promise<string[]> {
  const res = await fetch(rssUrl, NO_STORE);
  if (!res.ok) return [];
  const xml = decodeEntities(await res.text());
  return [...xml.matchAll(/<img[^>]+src="([^"]+)"/g)].map((m) =>
    m[1].replace(/\/\d+x\//, "/736x/")
  );
}

/** Every pin from every given feed, pooled and de-duplicated */
async function pooledPins(rssUrls: string[]): Promise<string[]> {
  const lists = await Promise.allSettled(rssUrls.map(pinsFromRss));
  const all = lists.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
  return [...new Set(all)];
}

function envFeeds(): string[] {
  return (process.env.PINTEREST_RSS_URLS ?? "")
    .split(",")
    .map((s) => parsePinterestBoard(s)?.rssUrl ?? s.trim())
    .filter(Boolean);
}

async function fromPinterestApi(): Promise<string[]> {
  const token = process.env.PINTEREST_ACCESS_TOKEN;
  const board = process.env.PINTEREST_BOARD_ID;
  if (!token || !board) return [];
  const res = await fetch(
    `https://api.pinterest.com/v5/boards/${board}/pins?page_size=100`,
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
  u.searchParams.set("count", "30");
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
  u.searchParams.set("per_page", "80");
  u.searchParams.set("page", String(1 + Math.floor(Math.random() * 5)));
  const res = await fetch(u, {
    headers: { Authorization: key },
    cache: "no-store",
  });
  if (!res.ok) return [];
  const json = await res.json();
  return (json.photos ?? []).map((p: any) => p.src?.portrait).filter(Boolean);
}

/**
 * Shuffle the WHOLE pool (Fisher-Yates) and take the first image not shown yet.
 * If every image has been shown, start over and tell the caller (exhausted),
 * so it can clear its used-image list.
 */
function choose(pool: string[], exclude: Set<string>) {
  const shuffled = shuffle(pool);
  const fresh = shuffled.find((u) => !exclude.has(u));
  return fresh
    ? { url: fresh, exhausted: false, poolSize: pool.length }
    : { url: shuffled[0], exhausted: true, poolSize: pool.length };
}

function reply(body: Record<string, unknown>) {
  return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
}

interface Body {
  /** Pinterest board links or RSS URLs (any format: normalized here) */
  boards?: string[];
  vibe?: string;
  /** Image URLs already used in this room */
  exclude?: string[];
}

export async function POST(req: NextRequest) {
  let body: Body = {};
  try {
    body = (await req.json()) as Body;
  } catch {
    /* empty body: defaults */
  }
  const exclude = new Set((body.exclude ?? []).filter((x) => typeof x === "string"));
  const boardFeeds = [
    ...new Set(
      (body.boards ?? [])
        .map((b) => (typeof b === "string" ? parsePinterestBoard(b)?.rssUrl : null))
        .filter((x): x is string => Boolean(x))
    ),
  ].slice(0, MAX_BOARDS);

  // 1. The room's own Pinterest boards override everything else
  if (boardFeeds.length) {
    try {
      const pins = await pooledPins(boardFeeds);
      if (pins.length) return reply({ ...choose(pins, exclude), source: "room-boards" });
    } catch {
      /* fall back to the defaults below */
    }
  }

  // 2. Default chain: Pinterest RSS (env) -> Pinterest API -> Unsplash -> Pexels -> built-in
  const query = pick(VIBE_QUERIES[body.vibe ?? "all"] ?? VIBE_QUERIES.all);
  const adapters: { name: string; run: () => Promise<string[]> }[] = [
    { name: "pinterest-rss", run: () => pooledPins(envFeeds()) },
    { name: "pinterest-api", run: fromPinterestApi },
    { name: "unsplash", run: () => fromUnsplash(query) },
    { name: "pexels", run: () => fromPexels(query) },
  ];

  for (const a of adapters) {
    try {
      const urls = await a.run();
      if (urls.length) return reply({ ...choose(urls, exclude), source: a.name });
    } catch {
      /* try next adapter */
    }
  }

  return reply({ ...choose(MOCK_IMAGES, exclude), source: "builtin" });
}
