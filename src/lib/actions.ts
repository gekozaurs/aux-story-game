import { supabase } from "./supabase";
import { announce, refetch } from "./roomSync";
import { MOCK_IMAGES } from "./mock";
import { activeBoards, parsePinterestBoard } from "./pinterest";
import { genRoomCode, randomColor, seededOrder, shuffle, uid } from "./utils";
import {
  DEFAULT_SETTINGS,
  MAX_HEARTS,
  MIN_HEARTS,
  type Player,
  type Room,
  type RoomBoard,
  type ImageSources,
  type RoomImage,
  type RoomSettings,
  type StoryLook,
  type Submission,
  type TrackResult,
  STICKER_MAX_SCALE,
  STICKER_MIN_SCALE,
  stickerHome,
} from "@/types/game";

export const MAX_PLAYERS = 12;
/** How many used image URLs a room remembers (across games) */
const USED_IMAGES_CAP = 400;

const IN_GAME = ["SUBMISSION", "VOTING", "ROUND_RESULTS"] as const;

function ok(res: { error: { message: string } | null }) {
  if (res.error) throw new Error(res.error.message);
}

const endsAt = (s: RoomSettings) =>
  s.submitSeconds > 0
    ? new Date(Date.now() + s.submitSeconds * 1000).toISOString()
    : null;

const nowIso = () => new Date().toISOString();

/* ------------------------------ Lobby ------------------------------ */

export async function createRoom(name: string) {
  const playerId = uid();
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = genRoomCode(5);
    const { error } = await supabase
      .from("rooms")
      .insert({ code, host_id: playerId, settings: DEFAULT_SETTINGS });
    if (error) {
      if (error.code === "23505") continue; // code collision, try another
      throw new Error(error.message);
    }
    ok(
      await supabase.from("players").insert({
        id: playerId,
        room_code: code,
        name: name.trim().slice(0, 16),
        color: randomColor(),
        active: true,
      })
    );
    return { code, playerId };
  }
  throw new Error("Could not create a room. Please try again.");
}

/**
 * Join, or REjoin: if this browser already has a player in the room
 * (saved in localStorage), that same player row comes back to life with
 * its color, submissions and ratings intact.
 */
export async function joinRoom(code: string, name: string, existingId?: string) {
  const roomCode = code.trim().toUpperCase();
  const cleanName = name.trim().slice(0, 16);
  // Asked together: one round trip instead of three before the join itself
  const [{ data: room, error }, mine, { count }] = await Promise.all([
    supabase.from("rooms").select("code").eq("code", roomCode).maybeSingle(),
    existingId
      ? supabase
          .from("players")
          .select("id")
          .eq("id", existingId)
          .eq("room_code", roomCode)
          .maybeSingle()
      : null,
    supabase
      .from("players")
      .select("id", { count: "exact", head: true })
      .eq("room_code", roomCode)
      .eq("active", true),
  ]);
  if (error) throw new Error(error.message);
  if (!room) throw new Error("Room not found. Check the code and try again.");

  if (existingId && mine?.data) {
    ok(
      await supabase
        .from("players")
        .update({ name: cleanName, active: true, left_at: null })
        .eq("id", existingId)
    );
    return { code: roomCode, playerId: existingId, rejoined: true };
  }

  if ((count ?? 0) >= MAX_PLAYERS) throw new Error("This room is full.");

  const playerId = existingId ?? uid();
  ok(
    await supabase.from("players").upsert(
      {
        id: playerId,
        room_code: roomCode,
        name: cleanName,
        color: randomColor(),
        active: true,
        left_at: null,
      },
      { onConflict: "id" }
    )
  );
  return { code: roomCode, playerId, rejoined: false };
}

export async function updateSettings(code: string, settings: RoomSettings) {
  ok(await supabase.from("rooms").update({ settings }).eq("code", code));
}

/** Host removes someone for good (their row is deleted, unlike leaving) */
export async function kickPlayer(playerId: string) {
  ok(await supabase.from("players").delete().eq("id", playerId));
  announce("players");
}

export async function setPlayerActive(playerId: string, active: boolean) {
  ok(
    await supabase
      .from("players")
      .update({ active, left_at: active ? null : nowIso() })
      .eq("id", playerId)
  );
}

/**
 * Take over as host from a host who has gone offline. Compare-and-swap on the
 * old host id, so if several clients try at once only the first one wins.
 */
export async function claimHost(code: string, staleHostId: string, newHostId: string) {
  ok(
    await supabase
      .from("rooms")
      .update({ host_id: newHostId })
      .eq("code", code)
      .eq("host_id", staleHostId)
  );
}

/**
 * Leave the room but keep your data, so you can rejoin later with the same
 * code. If you were host, the longest-standing active player takes over.
 * If that leaves fewer than 2 active players mid-game, the game ends.
 */
export async function leaveRoom(room: Room, playerId: string, players: Player[]) {
  await setPlayerActive(playerId, false);
  void toggleSkipVote(room.code, playerId, false).catch(() => {});

  const others = players
    .filter((p) => p.active && p.id !== playerId)
    .sort((a, b) => a.joined_at.localeCompare(b.joined_at));

  if (room.host_id === playerId && others.length) {
    await claimHost(room.code, playerId, others[0].id);
  }
  if ((IN_GAME as readonly string[]).includes(room.phase) && others.length < 2) {
    await endGame(room, "Not enough players left, so the game ended early.");
  }
}

/* ------------------------------ Boards ------------------------------ */

export async function addBoard(code: string, playerId: string, raw: string) {
  const parsed = parsePinterestBoard(raw);
  if (!parsed) {
    throw new Error(
      "That doesn't look like a Pinterest board link. Use one like pinterest.com/user/board/"
    );
  }
  const { error } = await supabase.from("room_boards").insert({
    room_code: code,
    url: parsed.url,
    rss_url: parsed.rssUrl,
    label: parsed.label,
    added_by: playerId,
    enabled: true,
  });
  if (error) {
    if (error.code === "23505") throw new Error("That board is already in the pool.");
    throw new Error(error.message);
  }
}

export async function setBoardEnabled(boardId: string, enabled: boolean) {
  ok(await supabase.from("room_boards").update({ enabled }).eq("id", boardId));
}

export async function removeBoard(boardId: string) {
  ok(await supabase.from("room_boards").delete().eq("id", boardId));
  announce("boards");
}

/* --------------------------- Custom images --------------------------- */

const isHttpUrl = (s: string) => {
  try {
    const u = new URL(s.trim());
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
};
export { isHttpUrl };

function imageError(error: { code?: string; message: string }): Error {
  if (error.code === "23505") return new Error("You already added that image.");
  return new Error(error.message);
}

/** Add a pasted image link (no limit) */
export async function addImageUrl(code: string, playerId: string, url: string) {
  const clean = url.trim();
  if (!isHttpUrl(clean)) throw new Error("That isn't a valid image link.");
  const { error } = await supabase
    .from("room_images")
    .insert({ room_code: code, added_by: playerId, url: clean, kind: "url" });
  if (error) throw imageError(error);
}

export async function updateImageUrl(imageId: string, url: string) {
  const clean = url.trim();
  if (!isHttpUrl(clean)) throw new Error("That isn't a valid image link.");
  const { error } = await supabase.from("room_images").update({ url: clean }).eq("id", imageId);
  if (error) throw imageError(error);
}

/**
 * Remove a custom image. Deleting the uploaded file itself is best effort:
 * the bucket can't be listed (so nobody can browse uploads), which also means
 * the browser isn't allowed to delete files. Unused files stay in Storage.
 */
export async function removeImage(img: RoomImage) {
  ok(await supabase.from("room_images").delete().eq("id", img.id));
  if (img.storage_path) {
    void supabase.storage.from(STORY_BUCKET).remove([img.storage_path]).catch(() => {});
  }
}

/** Total custom images in the room, without revealing whose or which */
export async function roomImageCount(code: string): Promise<number> {
  const { data, error } = await supabase.rpc("room_image_count", { p_code: code });
  if (error) return 0;
  return typeof data === "number" ? data : 0;
}

export const STORY_BUCKET = "story-images";

/** Upload one already-compressed image to Storage and add it to the pool */
export async function uploadImage(code: string, playerId: string, blob: Blob) {
  const ext = blob.type === "image/webp" ? "webp" : blob.type === "image/png" ? "png" : "jpg";
  const path = `${code}/${playerId}/${uid().replace(/-/g, "")}.${ext}`;
  const bucket = supabase.storage.from(STORY_BUCKET);
  const up = await bucket.upload(path, blob, {
    contentType: blob.type,
    cacheControl: "31536000",
    upsert: false,
  });
  if (up.error) throw new Error(up.error.message);
  const url = bucket.getPublicUrl(path).data.publicUrl;
  const { error } = await supabase.from("room_images").insert({
    room_code: code,
    added_by: playerId,
    url,
    kind: "upload",
    storage_path: path,
  });
  if (error) {
    await bucket.remove([path]); // e.g. over the 10-image limit: don't leave the file behind
    throw imageError(error);
  }
}

/** Tick / untick a photo source for the room (atomic, see set_image_source in SQL) */
export async function setImageSource(code: string, key: keyof ImageSources, on: boolean) {
  ok(await supabase.rpc("set_image_source", { p_code: code, p_key: key, p_on: on }));
}

/* ------------------------------ Images ------------------------------ */

/** Everything fetchImage needs to know about the room's photo sources */
export interface PoolCtx {
  boards: RoomBoard[];
  players: Player[];
}

interface PickedImage {
  url: string;
  /** used_images to save on the room after showing this image */
  used: string[];
}

/** Images already shown in this room, the one on screen included */
function usedImages(room: Room): string[] {
  const used = [...room.used_images];
  if (room.image_url && !used.includes(room.image_url)) used.push(room.image_url);
  return used;
}

type RandomImage = { url: string; exhausted: boolean };

/** What to ask /api/images/random for */
function imageRequest(room: Room, ctx: PoolCtx): string {
  const sources = room.image_sources;
  return JSON.stringify({
    sources,
    boards: sources.boards ? activeBoards(ctx.boards, ctx.players).map((b) => b.rss_url) : [],
    // Custom images are looked up on the server, so no browser (not even the
    // host's) ever downloads other players' private picks
    roomCode: room.code,
    vibe: room.settings.vibe,
    exclude: usedImages(room),
  });
}

/** Null when the API couldn't be reached or had nothing */
async function askForImage(body: string): Promise<RandomImage | null> {
  try {
    const res = await fetch("/api/images/random", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
      body,
    });
    const json = await res.json();
    return json.url ? { url: json.url as string, exhausted: Boolean(json.exhausted) } : null;
  } catch {
    return null;
  }
}

/** A photo picked ahead of time, for exactly this request */
let prepared: { body: string; image: Promise<RandomImage | null> } | null = null;

/** Host: pick the next photo during the results, so the next round starts without waiting for it */
export function prepareImage(room: Room, ctx: PoolCtx) {
  const body = imageRequest(room, ctx);
  if (prepared?.body !== body) prepared = { body, image: askForImage(body) };
}

/**
 * Pick the next photo from every ticked source (default feed, Pinterest
 * boards, custom images) pooled together. Images already shown in this room
 * are skipped until the whole pool has been used once.
 */
export async function fetchImage(room: Room, ctx: PoolCtx): Promise<PickedImage> {
  const used = usedImages(room);
  const skip = new Set(used);
  const remember = (url: string, exhausted: boolean): PickedImage => ({
    url,
    used: exhausted ? [url] : [...used, url].slice(-USED_IMAGES_CAP),
  });

  const body = imageRequest(room, ctx);
  // Used once. If the players, boards or settings changed since, ask again.
  const ready = prepared?.body === body ? prepared.image : null;
  prepared = null;
  const image = (await ready) ?? (await askForImage(body));
  if (image) return remember(image.url, image.exhausted);

  // Built-in photos
  const fresh = shuffle(MOCK_IMAGES).find((u) => !skip.has(u));
  return fresh ? remember(fresh, false) : remember(shuffle(MOCK_IMAGES)[0], true);
}

/* ------------------------------ Game flow ------------------------------ */

const freshRound = {
  skips_used: 0,
  skip_votes: [] as string[],
  story_order: [] as string[],
  current_story_index: 0,
};

export async function startGame(room: Room, ctx: PoolCtx) {
  const clear = async () => {
    ok(await supabase.from("submissions").delete().eq("room_code", room.code));
    ok(await supabase.from("ratings").delete().eq("room_code", room.code));
  };
  const [img] = await Promise.all([fetchImage(room, ctx), clear()]);
  ok(
    await supabase
      .from("rooms")
      .update({
        ...freshRound,
        phase: "SUBMISSION",
        round: 1,
        image_url: img.url,
        used_images: img.used,
        history: [],
        ended_reason: null,
        phase_ends_at: endsAt(room.settings),
      })
      .eq("code", room.code)
      .eq("phase", "LOBBY")
  );
}

/** Add or remove my "skip this photo" vote (atomic, see toggle_skip_vote in SQL) */
export async function toggleSkipVote(code: string, playerId: string, on: boolean) {
  ok(await supabase.rpc("toggle_skip_vote", { p_code: code, p_player: playerId, p_on: on }));
}

/** Host: swap the photo once enough players voted to skip */
export async function rerollImage(room: Room, ctx: PoolCtx) {
  const limit = room.settings.skips;
  if (limit === 0) throw new Error("Skipping is disabled in this room.");
  if (limit > 0 && room.skips_used >= limit) throw new Error("No skips left.");
  const img = await fetchImage(room, ctx);
  // New photo = everyone starts this round's picks over
  ok(
    await supabase
      .from("submissions")
      .delete()
      .eq("room_code", room.code)
      .eq("round", room.round)
  );
  let q = supabase
    .from("rooms")
    .update({
      image_url: img.url,
      used_images: img.used,
      skips_used: room.skips_used + 1,
      skip_votes: [],
      phase_ends_at: endsAt(room.settings),
    })
    .eq("code", room.code)
    .eq("round", room.round)
    .eq("phase", "SUBMISSION");
  if (room.image_url) q = q.eq("image_url", room.image_url); // only one reroll per photo
  ok(await q);
}

/** Same rule as the submissions_preview_url_check constraint */
const APPLE_PREVIEW = /^https:\/\/[a-z0-9.-]+\.(apple|mzstatic)\.com\//;

/**
 * Lock in a song. Idempotent: one row per (room_code, round, player_id) via the
 * submissions_one_per_round unique constraint, so a retry or a double tap just
 * updates the same row.
 *
 * `auto` (the timer ran out): only lands while the room is still in this
 * round's SUBMISSION, and never overwrites a song the player already locked in
 * by hand. Returns false when it was skipped for either reason.
 */
export async function submitSong(
  room: Room,
  playerId: string,
  track: TrackResult,
  startSec: number,
  look: StoryLook,
  opts: { auto?: boolean } = {}
): Promise<boolean> {
  const home = stickerHome(look.sticker);
  const clamp = (n: number) => Math.round(Math.min(100, Math.max(0, n)) * 10) / 10;
  const source = track.source ?? "youtube";
  if (source === "preview" ? !track.previewUrl : !track.videoId) {
    throw new Error("That song isn't ready to play yet. Try again in a second.");
  }
  if (opts.auto) {
    const { data, error } = await supabase
      .from("rooms")
      .select("code")
      .eq("code", room.code)
      .eq("round", room.round)
      .eq("phase", "SUBMISSION")
      .maybeSingle();
    ok({ error });
    if (!data) return false; // the host already moved on
  }
  const res = await supabase
    .from("submissions")
    .upsert(
      {
        room_code: room.code,
        round: room.round,
        player_id: playerId,
        video_id: source === "preview" ? "" : track.videoId,
        source,
        // Full songs keep it too: it's the only audio a saved story video can use.
        // (The database rejects any other host for this column.)
        preview_url:
          source === "preview" || APPLE_PREVIEW.test(track.previewUrl ?? "") ? track.previewUrl : null,
        alt_video_ids: source === "preview" ? [] : (track.altVideoIds ?? []).slice(0, 10),
        itunes_id: track.itunesId ?? null,
        title: track.title,
        artist: track.artist,
        thumbnail: track.thumbnail,
        duration_sec: track.durationSec,
        start_sec: startSec,
        sticker: look.sticker,
        sticker_x: clamp(look.x ?? home.x),
        sticker_y: clamp(look.y ?? home.y),
        sticker_scale:
          Math.round(Math.min(STICKER_MAX_SCALE, Math.max(STICKER_MIN_SCALE, look.scale)) * 100) /
          100,
        sticker_rotation: Math.round((((look.rotation % 360) + 540) % 360) - 180),
        filter: look.filter,
      },
      { onConflict: "room_code,round,player_id", ignoreDuplicates: Boolean(opts.auto) }
    )
    .select("id");
  ok(res);
  return (res.data?.length ?? 0) > 0;
}

export async function withdrawSong(room: Room, playerId: string) {
  ok(
    await supabase
      .from("submissions")
      .delete()
      .eq("room_code", room.code)
      .eq("round", room.round)
      .eq("player_id", playerId)
  );
  announce("subs");
}

/**
 * Host: SUBMISSION -> VOTING, playing the stories one by one in a shared order.
 * The picks are read fresh, so a song withdrawn or locked in a moment ago counts.
 *
 * `everyone`: only move on if all these players are really locked in (the
 * host's own copy said so, but it can be stale).
 */
export async function advanceFromSubmission(room: Room, opts: { everyone?: string[] } = {}) {
  const { data, error } = await supabase
    .from("submissions")
    .select("id, player_id")
    .eq("room_code", room.code)
    .eq("round", room.round);
  ok({ error });
  const picks = (data ?? []) as Pick<Submission, "id" | "player_id">[];
  if (opts.everyone && !opts.everyone.every((id) => picks.some((s) => s.player_id === id))) {
    refetch("subs");
    return;
  }
  const order = seededOrder(picks, `${room.code}-${room.round}`).map((s) => s.id);
  ok(
    await supabase
      .from("rooms")
      .update(
        order.length
          ? { phase: "VOTING", story_order: order, current_story_index: 0, phase_ends_at: null }
          : { phase: "ROUND_RESULTS", story_order: [], phase_ends_at: null }
      )
      .eq("code", room.code)
      .eq("round", room.round)
      .eq("phase", "SUBMISSION")
  );
}

export async function rateStory(
  room: Room,
  sub: Submission,
  raterId: string,
  hearts: number
) {
  if (sub.player_id === raterId) throw new Error("You can't rate your own story.");
  const h = Math.round(hearts);
  if (h < MIN_HEARTS || h > MAX_HEARTS) throw new Error("Pick 1 to 10 hearts.");
  ok(
    await supabase.from("ratings").upsert(
      {
        room_code: room.code,
        round: room.round,
        submission_id: sub.id,
        author_id: sub.player_id,
        rater_id: raterId,
        hearts: h,
      },
      { onConflict: "submission_id,rater_id" }
    )
  );
}

/** Host: next story, or the round recap after the last one */
export async function advanceStory(room: Room) {
  const idx = room.current_story_index;
  const more = idx + 1 < room.story_order.length;
  ok(
    await supabase
      .from("rooms")
      .update(
        more
          ? { current_story_index: idx + 1 }
          : { phase: "ROUND_RESULTS", phase_ends_at: null }
      )
      .eq("code", room.code)
      .eq("round", room.round)
      .eq("phase", "VOTING")
      .eq("current_story_index", idx)
  );
}

/**
 * Host: the story on screen isn't in the host's copy. Skip it only if it's
 * really gone from the database; otherwise the copy is stale, so reload it.
 */
export async function skipMissingStory(room: Room, storyId: string | undefined) {
  if (storyId) {
    const { data, error } = await supabase.from("submissions").select("id").eq("id", storyId).maybeSingle();
    ok({ error });
    if (data) {
      refetch("subs");
      return;
    }
  }
  await advanceStory(room);
}

export async function nextRound(room: Room, ctx: PoolCtx) {
  if (room.round >= room.settings.rounds) {
    ok(
      await supabase
        .from("rooms")
        .update({ phase: "GAME_OVER", phase_ends_at: null })
        .eq("code", room.code)
        .eq("phase", "ROUND_RESULTS")
    );
    return;
  }
  const img = await fetchImage(room, ctx);
  ok(
    await supabase
      .from("rooms")
      .update({
        ...freshRound,
        phase: "SUBMISSION",
        round: room.round + 1,
        image_url: img.url,
        used_images: img.used,
        phase_ends_at: endsAt(room.settings),
      })
      .eq("code", room.code)
      .eq("round", room.round)
      .eq("phase", "ROUND_RESULTS")
  );
}

/** End the game right away (e.g. only one player left) and go to the final reveal */
export async function endGame(room: Room, reason: string) {
  ok(
    await supabase
      .from("rooms")
      .update({ phase: "GAME_OVER", phase_ends_at: null, ended_reason: reason })
      .eq("code", room.code)
      .in("phase", [...IN_GAME])
  );
}

export async function playAgain(room: Room) {
  ok(await supabase.from("submissions").delete().eq("room_code", room.code));
  ok(await supabase.from("ratings").delete().eq("room_code", room.code));
  ok(
    await supabase
      .from("rooms")
      .update({
        ...freshRound,
        phase: "LOBBY",
        round: 0,
        image_url: null,
        history: [],
        ended_reason: null,
        phase_ends_at: null,
        // Kept on purpose for the rematch: used_images (no repeat photos),
        // image_sources, and the room_boards / room_images rows
      })
      .eq("code", room.code)
  );
}
