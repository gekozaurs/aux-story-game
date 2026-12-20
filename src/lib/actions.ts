import { supabase } from "./supabase";
import { MOCK_IMAGES } from "./mock";
import { genRoomCode, randomColor, uid } from "./utils";
import {
  DEFAULT_SETTINGS,
  POINTS_PER_VOTE,
  type HistoryEntry,
  type Player,
  type Room,
  type RoomSettings,
  type Submission,
  type TrackResult,
  type Vote,
} from "@/types/game";

export const MAX_PLAYERS = 12;

function ok(res: { error: { message: string } | null }) {
  if (res.error) throw new Error(res.error.message);
}

const endsAt = (s: RoomSettings) =>
  s.submitSeconds > 0
    ? new Date(Date.now() + s.submitSeconds * 1000).toISOString()
    : null;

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
      })
    );
    return { code, playerId };
  }
  throw new Error("Could not create a room. Please try again.");
}

export async function joinRoom(code: string, name: string, existingId?: string) {
  const roomCode = code.trim().toUpperCase();
  const { data: room, error } = await supabase
    .from("rooms")
    .select("code")
    .eq("code", roomCode)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!room) throw new Error("Room not found. Check the code and try again.");

  const { count } = await supabase
    .from("players")
    .select("id", { count: "exact", head: true })
    .eq("room_code", roomCode);
  if ((count ?? 0) >= MAX_PLAYERS && !existingId) {
    throw new Error("This room is full.");
  }

  const playerId = existingId ?? uid();
  ok(
    await supabase.from("players").upsert(
      {
        id: playerId,
        room_code: roomCode,
        name: name.trim().slice(0, 16),
        color: randomColor(),
      },
      { onConflict: "id" }
    )
  );
  return { code: roomCode, playerId };
}

export async function updateSettings(code: string, settings: RoomSettings) {
  ok(await supabase.from("rooms").update({ settings }).eq("code", code));
}

export async function kickPlayer(playerId: string) {
  ok(await supabase.from("players").delete().eq("id", playerId));
}

/** Remove yourself; if you were host, the longest-standing player becomes host */
export async function leaveRoom(code: string, playerId: string) {
  const { data: room } = await supabase
    .from("rooms")
    .select("host_id")
    .eq("code", code)
    .maybeSingle();
  ok(await supabase.from("players").delete().eq("id", playerId));
  if (!room || room.host_id !== playerId) return;
  const { data: rest } = await supabase
    .from("players")
    .select("id")
    .eq("room_code", code)
    .order("joined_at", { ascending: true })
    .limit(1);
  if (rest && rest.length) {
    ok(await supabase.from("rooms").update({ host_id: rest[0].id }).eq("code", code));
  } else {
    await supabase.from("rooms").delete().eq("code", code);
  }
}

/* ------------------------------ Images ------------------------------ */

export async function fetchImage(
  settings: RoomSettings,
  exclude: (string | null)[]
): Promise<string> {
  const skip = exclude.filter((x): x is string => Boolean(x));
  const pool = (settings.customPool ?? []).filter(Boolean);
  if (pool.length) {
    const fresh = pool.filter((u) => !skip.includes(u));
    const list = fresh.length ? fresh : pool;
    return list[Math.floor(Math.random() * list.length)];
  }
  try {
    const qs = new URLSearchParams({
      vibe: settings.vibe,
      exclude: skip.slice(-15).join("|"),
    });
    const res = await fetch(`/api/images/random?${qs.toString()}`);
    const json = await res.json();
    if (json.url) return json.url as string;
  } catch {
    /* fall through to built-in */
  }
  return MOCK_IMAGES[Math.floor(Math.random() * MOCK_IMAGES.length)];
}

const usedImages = (room: Room) => [
  room.image_url,
  ...room.history.map((h) => h.image_url),
];

/* ------------------------------ Game flow ------------------------------ */

export async function startGame(room: Room) {
  const image = await fetchImage(room.settings, []);
  ok(await supabase.from("submissions").delete().eq("room_code", room.code));
  ok(await supabase.from("votes").delete().eq("room_code", room.code));
  ok(await supabase.from("players").update({ score: 0 }).eq("room_code", room.code));
  ok(
    await supabase
      .from("rooms")
      .update({
        phase: "SUBMISSION",
        round: 1,
        image_url: image,
        skips_used: 0,
        history: [],
        phase_ends_at: endsAt(room.settings),
      })
      .eq("code", room.code)
      .eq("phase", "LOBBY")
  );
}

export async function rerollImage(room: Room) {
  const limit = room.settings.skips;
  if (limit === 0) throw new Error("Skipping is disabled in this room.");
  if (limit > 0 && room.skips_used >= limit) throw new Error("No skips left.");
  const image = await fetchImage(room.settings, usedImages(room));
  // New photo = everyone starts this round's picks over
  ok(
    await supabase
      .from("submissions")
      .delete()
      .eq("room_code", room.code)
      .eq("round", room.round)
  );
  ok(
    await supabase
      .from("rooms")
      .update({
        image_url: image,
        skips_used: room.skips_used + 1,
        phase_ends_at: endsAt(room.settings),
      })
      .eq("code", room.code)
      .eq("phase", "SUBMISSION")
  );
}

export async function submitSong(
  room: Room,
  playerId: string,
  track: TrackResult,
  startSec: number
) {
  ok(
    await supabase.from("submissions").upsert(
      {
        room_code: room.code,
        round: room.round,
        player_id: playerId,
        video_id: track.videoId,
        title: track.title,
        artist: track.artist,
        thumbnail: track.thumbnail,
        duration_sec: track.durationSec,
        start_sec: startSec,
      },
      { onConflict: "room_code,round,player_id" }
    )
  );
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
}

/** Host: SUBMISSION -> VOTING (or straight to results if there's nothing to vote on) */
export async function advanceFromSubmission(
  room: Room,
  players: Player[],
  subs: Submission[]
) {
  if (subs.length < 2) {
    await finishRound(room, players, subs, []);
    return;
  }
  ok(
    await supabase
      .from("rooms")
      .update({ phase: "VOTING", phase_ends_at: null })
      .eq("code", room.code)
      .eq("round", room.round)
      .eq("phase", "SUBMISSION")
  );
}

export async function castVote(room: Room, voterId: string, submissionId: string) {
  ok(
    await supabase.from("votes").upsert(
      {
        room_code: room.code,
        round: room.round,
        voter_id: voterId,
        submission_id: submissionId,
      },
      { onConflict: "room_code,round,voter_id" }
    )
  );
}

/** Host: tally votes, award points, save the winner for the recap, show results */
export async function finishRound(
  room: Room,
  players: Player[],
  subs: Submission[],
  votes: Vote[]
) {
  const byId = new Map(subs.map((s) => [s.id, s]));
  const tally = new Map<string, number>(); // owner player id -> votes
  for (const v of votes) {
    const s = byId.get(v.submission_id);
    if (!s || s.player_id === v.voter_id) continue;
    tally.set(s.player_id, (tally.get(s.player_id) ?? 0) + 1);
  }

  const ranked = [...subs].sort(
    (a, b) =>
      (tally.get(b.player_id) ?? 0) - (tally.get(a.player_id) ?? 0) ||
      a.created_at.localeCompare(b.created_at)
  );
  const winner = ranked[0];

  const history: HistoryEntry[] = [...room.history];
  if (winner && room.image_url) {
    history.push({
      round: room.round,
      image_url: room.image_url,
      winner_name: players.find((p) => p.id === winner.player_id)?.name ?? "Player",
      votes: tally.get(winner.player_id) ?? 0,
      video_id: winner.video_id,
      title: winner.title,
      artist: winner.artist,
      thumbnail: winner.thumbnail,
      start_sec: winner.start_sec,
      snippet_seconds: room.settings.snippetSeconds,
    });
  }

  // The phase guard makes sure points are only ever awarded once per round
  const { data, error } = await supabase
    .from("rooms")
    .update({ phase: "ROUND_RESULTS", history, phase_ends_at: null })
    .eq("code", room.code)
    .eq("round", room.round)
    .in("phase", ["SUBMISSION", "VOTING"])
    .select("code");
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) return;

  await Promise.all(
    players
      .filter((p) => (tally.get(p.id) ?? 0) > 0)
      .map((p) =>
        supabase
          .from("players")
          .update({ score: p.score + (tally.get(p.id) ?? 0) * POINTS_PER_VOTE })
          .eq("id", p.id)
      )
  );
}

export async function nextRound(room: Room) {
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
  const image = await fetchImage(room.settings, usedImages(room));
  ok(
    await supabase
      .from("rooms")
      .update({
        phase: "SUBMISSION",
        round: room.round + 1,
        image_url: image,
        skips_used: 0,
        phase_ends_at: endsAt(room.settings),
      })
      .eq("code", room.code)
      .eq("round", room.round)
      .eq("phase", "ROUND_RESULTS")
  );
}

export async function playAgain(room: Room) {
  ok(await supabase.from("submissions").delete().eq("room_code", room.code));
  ok(await supabase.from("votes").delete().eq("room_code", room.code));
  ok(await supabase.from("players").update({ score: 0 }).eq("room_code", room.code));
  ok(
    await supabase
      .from("rooms")
      .update({
        phase: "LOBBY",
        round: 0,
        image_url: null,
        skips_used: 0,
        history: [],
        phase_ends_at: null,
      })
      .eq("code", room.code)
  );
}