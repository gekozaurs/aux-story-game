/* eslint-disable @typescript-eslint/no-explicit-any */

import { NextRequest, NextResponse } from "next/server";
import { MOCK_IMAGES } from "@/lib/mock";
import { displayUrl, hiResPin, originalFallbacks, parsePinterestBoard } from "@/lib/pinterest";
import { shuffle } from "@/lib/utils";
import { supabase } from "@/lib/supabase";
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

/** All pin images in one RSS feed, upgraded to full resolution (/originals/) */
async function pinsFromRss(rssUrl: string): Promise<string[]> {
  const res = await fetch(rssUrl, NO_STORE);
  if (!res.ok) return [];
  const xml = decodeEntities(await res.text());
  return [...xml.matchAll(/<img[^>]+src="([^"]+)"/g)].map((m) => hiResPin(m[1]));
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
        p.media?.images?.originals?.url ??
        p.media?.images?.["1200x"]?.url ??
        p.media?.images?.["600x"]?.url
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
  // src.portrait is only 800x1200: ask the CDN for a sharp 1080x1920 crop instead
  return (json.photos ?? [])
    .map((p: any) =>
      p.src?.original
        ? `${p.src.original}?auto=compress&cs=tinysrgb&fit=crop&w=1080&h=1920`
        : p.src?.portrait
    )
    .filter(Boolean);
}

/**
 * Shuffle the WHOLE pool (Fisher-Yates) and take the first image not shown yet.
 * If every image has been shown, start over and tell the caller (exhausted),
 * so it can clear its used-image list.
 */
function choose(pool: string[], exclude: Set<string>) {
  const shuffled = shuffle(pool);
  // A pin counts as used whatever size it was stored at (1200px or 736px fallback)
  const used = new Set([...exclude].map(displayUrl));
  const seen = (u: string) => used.has(displayUrl(u));
  const fresh = shuffled.find((u) => !seen(u));
  return fresh
    ? { url: fresh, exhausted: false, poolSize: pool.length }
    : { url: shuffled[0], exhausted: true, poolSize: pool.length };
}

function reply(body: Record<string, unknown>) {
  return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
}

/** Some pin originals are missing (different file type): the best size that exists */
async function verified(url: string): Promise<string> {
  const smaller = originalFallbacks(url);
  if (!smaller.length) return url;
  const exists = async (u: string) => {
    try {
      const res = await fetch(u, { method: "HEAD", cache: "no-store", signal: AbortSignal.timeout(2500) });
      return res.ok;
    } catch {
      return false;
    }
  };
  // Asked together, so a slow host costs one timeout, not two
  const [large, small] = smaller;
  const [hasOriginal, hasLarge] = await Promise.all([exists(url), exists(large)]);
  return hasOriginal ? url : hasLarge ? large : small;
}

/** The default photo pool: first source that returns anything */
async function defaultPool(vibe: string | undefined): Promise<{ urls: string[]; source: string }> {
  const query = pick(VIBE_QUERIES[vibe ?? "all"] ?? VIBE_QUERIES.all);
  const adapters: { name: string; run: () => Promise<string[]> }[] = [
    { name: "pinterest-rss", run: () => pooledPins(envFeeds()) },
    { name: "pinterest-api", run: fromPinterestApi },
    { name: "unsplash", run: () => fromUnsplash(query) },
    { name: "pexels", run: () => fromPexels(query) },
  ];
  for (const a of adapters) {
    try {
      const urls = await a.run();
      if (urls.length) return { urls, source: a.name };
    } catch {
      /* try next adapter */
    }
  }
  return { urls: MOCK_IMAGES, source: "builtin" };
}

async function customImages(roomCode: unknown): Promise<string[]> {
  if (typeof roomCode !== "string" || !/^[A-Z0-9]{4,8}$/.test(roomCode)) return [];
  const { data, error } = await supabase
    .from("room_images")
    .select("url")
    .eq("room_code", roomCode);
  if (error || !data) return [];
  return [
    ...new Set(
      data
        .map((r: { url: unknown }) => r.url)
        .filter((u): u is string => typeof u === "string" && /^https?:\/\//i.test(u))
    ),
  ].map(hiResPin);
}

interface Body {
  /** Which sources to pool. Missing = defaults only (older clients). */
  sources?: { default?: boolean; boards?: boolean; custom?: boolean };
  /** Pinterest board links or RSS URLs (any format: normalized here) */
  boards?: string[];
  /** Room whose custom images (links + uploads) should be pooled. Looked up
   *  here on the server so players' browsers never see each other's picks. */
  roomCode?: string;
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

  const sources = body.sources ?? { default: true };
  const custom = sources.custom ? await customImages(body.roomCode) : [];

  // Pool every ticked source together
  const pool: string[] = [];
  const used: string[] = [];
  if (sources.boards && boardFeeds.length) {
    try {
      const pins = await pooledPins(boardFeeds);
      if (pins.length) {
        pool.push(...pins);
        used.push("room-boards");
      }
    } catch {
      /* board feeds down: other sources still count */
    }
  }
  if (sources.custom && custom.length) {
    pool.push(...custom);
    used.push("custom");
  }
  // Defaults when ticked, or as the safety net when nothing else had images
  if (sources.default || pool.length === 0) {
    const d = await defaultPool(body.vibe);
    pool.push(...d.urls);
    used.push(d.source);
  }

  const picked = choose([...new Set(pool)], exclude);
  return reply({ ...picked, url: await verified(picked.url), source: used.join("+") });
}
