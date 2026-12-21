import type { NextRequest } from "next/server";
import { parsePinterestBoard } from "@/lib/pinterest";

/** Pins returned per board (matches the saved-board cap on the client) */
const MAX_IMAGES = 60;

const HEADERS: HeadersInit = {
  "Cache-Control": "no-cache",
  // Pinterest serves an empty page to some non-browser user agents
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
};

function decodeEntities(s: string) {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}

function reply(body: Record<string, unknown>, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * GET /api/boards/preview?url=<pinterest board link>
 * The board's title and up to 60 pin images (thumbnail URLs) from its RSS feed,
 * so a saved board can show what's on it. Only Pinterest RSS URLs are fetched.
 */
export async function GET(req: NextRequest) {
  const raw = req.nextUrl.searchParams.get("url") ?? "";
  const board = parsePinterestBoard(raw.slice(0, 500));
  if (!board) return reply({ error: "Not a Pinterest board link" }, 400);

  try {
    const res = await fetch(board.rssUrl, {
      cache: "no-store",
      headers: HEADERS,
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return reply({ error: "Board feed unavailable" }, 502);
    const xml = decodeEntities(await res.text());

    // <channel><title> is the board name; item titles come after it
    const title = /<channel>[\s\S]*?<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i.exec(xml)?.[1]?.trim() ?? "";
    const images = [
      ...new Set(
        [...xml.matchAll(/<img[^>]+src="([^"]+)"/g)]
          .map((m) => m[1])
          .filter((u) => /^https:\/\/i\.pinimg\.com\//i.test(u))
      ),
    ]
      .slice(0, MAX_IMAGES)
      .map((url) => ({ url }));

    return reply({
      url: board.url,
      rssUrl: board.rssUrl,
      boardId: board.label,
      name: title.slice(0, 120),
      images,
    });
  } catch {
    return reply({ error: "Board feed unavailable" }, 502);
  }
}
