import { supabase, supabaseConfigured } from "@/lib/supabase";

/**
 * GET /api/cron/keep-alive: a few tiny reads once a day (schedule in
 * vercel.json), so Supabase's free tier is less likely to pause the project
 * after a quiet week. Its docs say "a few user requests to the database each
 * day" is typically enough, so this makes one per table instead of a single ping.
 * https://supabase.com/docs/guides/platform/free-project-pausing
 *
 * Vercel sends `Authorization: Bearer $CRON_SECRET` with every cron call.
 * Without that env var the route refuses everyone. A failed read returns 500,
 * so it shows up as an error in Vercel's cron logs.
 */
const TABLES = ["rooms", "players", "submissions", "ratings", "room_boards", "room_images"];

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  if (!supabaseConfigured) {
    return Response.json({ ok: false, error: "Supabase env vars are missing" }, { status: 500 });
  }
  const signal = AbortSignal.timeout(8000);
  const reads = await Promise.all(TABLES.map((t) => supabase.from(t).select("*").limit(1).abortSignal(signal)));
  const failed = TABLES.filter((_, i) => reads[i].error);
  if (failed.length) {
    console.error("[cron/keep-alive] failed:", failed.join(", "), reads.find((r) => r.error)?.error?.message);
    return Response.json({ ok: false, failed }, { status: 500 });
  }
  return Response.json({ ok: true, reads: reads.length });
}
