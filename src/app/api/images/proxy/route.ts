import { NextRequest, NextResponse } from "next/server";

/** Apple's 30s song previews: this exact host, audio only */
const AUDIO_HOST = "audio-ssl.itunes.apple.com";
/** Hosts story photos and album art come from. "." prefix = any subdomain. */
const HOSTS = [
  "i.pinimg.com",
  "i.ytimg.com",
  "img.youtube.com",
  ".mzstatic.com",
  ".googleusercontent.com",
  ".ggpht.com",
  "images.unsplash.com",
  "images.pexels.com",
  "picsum.photos",
  ".picsum.photos",
  AUDIO_HOST,
];
/** Raster only: an SVG served from our own origin could run scripts */
const IMAGE_TYPES = /^image\/(?:jpeg|png|webp|gif|avif)\b/i;
const AUDIO_TYPES = /^audio\/(?:x-m4p|x-m4a|mp4|aac|mpeg)\b/i;
const MAX_BYTES = 20 * 1024 * 1024;
const MAX_REDIRECTS = 3;
/** For the host to answer. The body then streams at the player's own pace. */
const RESPONSE_MS = 10_000;

function parseUrl(raw: string, base?: URL): URL | null {
  try {
    return new URL(raw, base);
  } catch {
    return null;
  }
}

const supabaseHost = parseUrl(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "")?.hostname;

function allowed(u: URL | null): u is URL {
  if (!u || u.protocol !== "https:" || u.port || u.username || u.password) return false;
  if (u.hostname === supabaseHost) return u.pathname.startsWith("/storage/v1/object/public/");
  return HOSTS.some((h) => (h.startsWith(".") ? u.hostname.endsWith(h) : u.hostname === h));
}

const fail = (status: number, error: string) =>
  NextResponse.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

/**
 * Same-origin copy of a story's image or song preview, for saving the story
 * when the file's own host doesn't allow CORS. Known hosts only, and every redirect is
 * checked again, so this can't be used to reach anything else.
 */
export async function GET(req: NextRequest) {
  let url = parseUrl(req.nextUrl.searchParams.get("url") ?? "");
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), RESPONSE_MS);

  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      if (!allowed(url)) return fail(hop ? 502 : 400, "Host not allowed");
      const res = await fetch(url, { redirect: "manual", cache: "no-store", signal: abort.signal });

      if (res.status >= 300 && res.status < 400) {
        url = parseUrl(res.headers.get("location") ?? "", url);
        continue;
      }
      const types = url.hostname === AUDIO_HOST ? AUDIO_TYPES : IMAGE_TYPES;
      const type = res.headers.get("content-type") ?? "";
      if (!res.ok || !res.body || !types.test(type)) return fail(502, "File unavailable");
      if (Number(res.headers.get("content-length")) > MAX_BYTES) return fail(413, "File too large");

      // Streamed (originals can exceed a function's buffered response limit),
      // and counted, since content-length is optional
      let sent = 0;
      const capped = res.body.pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, ctl) {
            sent += chunk.byteLength;
            if (sent > MAX_BYTES) ctl.error(new Error("File too large"));
            else ctl.enqueue(chunk);
          },
        })
      );
      return new NextResponse(capped, {
        headers: {
          "Content-Type": type,
          "Cache-Control": "public, max-age=86400",
          "X-Content-Type-Options": "nosniff",
          // Our own pages only: not a free proxy for other sites
          "Access-Control-Allow-Origin": req.nextUrl.origin,
          "Cross-Origin-Resource-Policy": "same-origin",
        },
      });
    }
    return fail(502, "Too many redirects");
  } catch {
    return fail(502, "File unavailable");
  } finally {
    clearTimeout(timer);
  }
}
