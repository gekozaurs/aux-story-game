"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import {
  DEFAULT_IMAGE_SOURCES,
  DEFAULT_SETTINGS,
  type Player,
  type Rating,
  type Room,
  type RoomBoard,
  type RoomImage,
  type Submission,
} from "@/types/game";

const arr = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

/** Fills in defaults so the UI still works if a SQL migration hasn't run yet */
function normalizeRoom(r: Room): Room {
  return {
    ...r,
    settings: { ...DEFAULT_SETTINGS, ...(r.settings ?? {}) },
    history: arr(r.history),
    story_order: arr<string>(r.story_order),
    current_story_index: r.current_story_index ?? 0,
    story_started_at: r.story_started_at ?? null,
    round_started_at: r.round_started_at ?? null,
    skip_votes: arr<string>(r.skip_votes),
    used_images: arr<string>(r.used_images),
    ended_reason: r.ended_reason ?? null,
    image_sources: { ...DEFAULT_IMAGE_SOURCES, ...(r.image_sources ?? {}) },
  };
}

const normalizePlayers = (ps: Player[]) =>
  ps.map((p) => ({ ...p, active: p.active ?? true, left_at: p.left_at ?? null }));

const normalizeSubs = (ss: Submission[]) =>
  ss.map((s) => ({
    ...s,
    sticker: s.sticker ?? "pill",
    image_url: s.image_url ?? null,
    submitted_at: s.submitted_at ?? s.created_at,
    round_started_at: s.round_started_at ?? null,
    sticker_x: s.sticker_x ?? null,
    sticker_y: s.sticker_y ?? null,
    sticker_scale: s.sticker_scale ?? 1,
    sticker_rotation: s.sticker_rotation ?? 0,
    filter: s.filter ?? "normal",
  }));

type Key = "room" | "players" | "subs" | "ratings" | "boards" | "images";

/** Local copies the UI can update instantly (optimistic UI) */
export interface RoomState {
  room: Room | null;
  players: Player[];
  submissions: Submission[];
  ratings: Rating[];
  boards: RoomBoard[];
  images: RoomImage[];
}

export type Optimistic = <K extends keyof RoomState>(
  key: K,
  update: (prev: RoomState[K]) => RoomState[K],
  write: () => Promise<unknown>,
  errorMessage?: string
) => Promise<boolean>;

const KEY_OF: Record<keyof RoomState, Key> = {
  room: "room",
  players: "players",
  submissions: "subs",
  ratings: "ratings",
  boards: "boards",
  images: "images",
};

/**
 * Loads a room and keeps it live through Supabase Realtime.
 * - Bursts of realtime events are coalesced into one refetch per table.
 * - Identical refetches (the 5s safety poll) don't re-render anything.
 * - `optimistic()` updates the screen first, writes second, then re-syncs.
 * - Custom images: each player only ever loads THEIR OWN (privacy).
 */
export function useRoom(code: string, meId: string | null) {
  const [room, setRoom] = useState<Room | null>(null);
  const [players, setPlayers] = useState<Player[]>([]);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [ratings, setRatings] = useState<Rating[]>([]);
  const [boards, setBoards] = useState<RoomBoard[]>([]);
  const [images, setImages] = useState<RoomImage[]>([]);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef<Record<string, number>>({});
  const lastJson = useRef<Record<string, string>>({});
  /** Optimistic writes still in flight, per key. While > 0, server echoes of the
   *  intermediate values are ignored so rapid clicks never snap the UI back. */
  const pending = useRef<Record<string, number>>({});
  /** Writes per key run one after another, so the server ends on the LAST click */
  const queue = useRef<Record<string, Promise<unknown>>>({});

  /** Only re-render when the room row actually changed */
  const applyRoom = useCallback((r: Room) => {
    if (pending.current.room) return; // local optimistic state is newer
    const json = JSON.stringify(r);
    if (lastJson.current.room === json) return;
    lastJson.current.room = json;
    setRoom(normalizeRoom(r));
  }, []);

  const guard = useCallback(
    async <T>(
      key: Key,
      run: () => PromiseLike<{ data: T | null; error: unknown }>,
      apply: (d: T) => void
    ) => {
      const n = (seq.current[key] = (seq.current[key] ?? 0) + 1);
      const res = await run();
      if (res.error || res.data === null || seq.current[key] !== n) return;
      if (pending.current[key]) return; // a newer optimistic value is on screen
      const json = JSON.stringify(res.data);
      if (lastJson.current[key] === json) return;
      lastJson.current[key] = json;
      apply(res.data);
    },
    []
  );

  const loadRoom = useCallback(async () => {
    const n = (seq.current.room = (seq.current.room ?? 0) + 1);
    const { data, error: err } = await supabase
      .from("rooms")
      .select("*")
      .eq("code", code)
      .maybeSingle();
    if (seq.current.room !== n) return;
    if (err) {
      setError(err.message);
      return;
    }
    if (!data) {
      lastJson.current.room = "";
      setNotFound(true);
      setRoom(null);
      return;
    }
    setNotFound(false);
    setError(null);
    applyRoom(data as Room);
  }, [code, applyRoom]);

  const loaders = useMemo<Record<Key, () => Promise<void>>>(
    () => ({
      room: loadRoom,
      players: () =>
        guard<Player[]>(
          "players",
          () =>
            supabase
              .from("players")
              .select("*")
              .eq("room_code", code)
              .order("joined_at", { ascending: true }),
          (d) => setPlayers(normalizePlayers(d))
        ),
      subs: () =>
        guard<Submission[]>(
          "subs",
          () => supabase.from("submissions").select("*").eq("room_code", code),
          (d) => setSubmissions(normalizeSubs(d))
        ),
      ratings: () =>
        guard<Rating[]>(
          "ratings",
          () => supabase.from("ratings").select("*").eq("room_code", code),
          setRatings
        ),
      boards: () =>
        guard<RoomBoard[]>(
          "boards",
          () =>
            supabase
              .from("room_boards")
              .select("*")
              .eq("room_code", code)
              .order("created_at", { ascending: true }),
          setBoards
        ),
      images: async () => {
        if (!meId) return;
        await guard<RoomImage[]>(
          "images",
          () =>
            supabase
              .from("room_images")
              .select("*")
              .eq("room_code", code)
              .eq("added_by", meId) // only my own: nobody can peek at other players' picks
              .order("created_at", { ascending: true }),
          setImages
        );
      },
    }),
    [code, meId, guard, loadRoom]
  );

  const loadAll = useCallback(async () => {
    await Promise.all(Object.values(loaders).map((l) => l()));
  }, [loaders]);

  // Coalesce realtime bursts (e.g. "Play again" deletes dozens of rows at once)
  const timers = useRef<Partial<Record<Key, ReturnType<typeof setTimeout>>>>({});
  const reload = useCallback(
    (key: Key, delay = 120) => {
      clearTimeout(timers.current[key]);
      timers.current[key] = setTimeout(() => void loaders[key](), delay);
    },
    [loaders]
  );

  const setters = useMemo(
    () => ({
      room: setRoom,
      players: setPlayers,
      submissions: setSubmissions,
      ratings: setRatings,
      boards: setBoards,
      images: setImages,
    }),
    []
  );

  /** Update the screen now, write in the background, then re-sync with the server */
  const optimistic = useCallback<Optimistic>(
    async (key, update, write, errorMessage) => {
      const k = KEY_OF[key];
      pending.current[k] = (pending.current[k] ?? 0) + 1;
      (setters[key] as unknown as (fn: typeof update) => void)(update); // instant
      // Chain behind earlier writes to the same key: in-order, last click wins
      const run = (queue.current[k] ?? Promise.resolve()).catch(() => {}).then(write);
      queue.current[k] = run;
      try {
        await run;
        return true;
      } catch (e) {
        toast.error(errorMessage ?? (e as Error).message, { id: `write-${k}` });
        return false;
      } finally {
        pending.current[k] -= 1;
        // Re-sync once, after the burst settles (also reverts a failed write)
        if (!pending.current[k]) {
          lastJson.current[k] = "";
          void loaders[k]();
        }
      }
    },
    [setters, loaders]
  );

  useEffect(() => {
    if (!code) return;
    let alive = true;
    const t = timers.current;
    loadAll().finally(() => {
      if (alive) setLoading(false);
    });

    let channel = supabase
      .channel(`room-${code}-${Math.random().toString(36).slice(2, 7)}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "rooms", filter: `code=eq.${code}` },
        (payload) => {
          if (payload.eventType === "DELETE") {
            lastJson.current.room = "";
            setNotFound(true);
            setRoom(null);
            return;
          }
          applyRoom(payload.new as unknown as Room);
        }
      );

    const tables: [string, Key][] = [
      ["players", "players"],
      ["submissions", "subs"],
      ["ratings", "ratings"],
      ["room_boards", "boards"],
    ];
    for (const [table, key] of tables) {
      channel = channel
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table, filter: `room_code=eq.${code}` },
          () => reload(key)
        )
        // Deletes can't be filtered by Supabase, so listen to all and refetch (coalesced)
        .on("postgres_changes", { event: "DELETE", schema: "public", table }, () => reload(key));
    }
    if (meId) {
      channel = channel
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "room_images", filter: `added_by=eq.${meId}` },
          () => reload("images")
        )
        .on("postgres_changes", { event: "DELETE", schema: "public", table: "room_images" }, () =>
          reload("images")
        );
    }

    channel.subscribe((status) => {
      if (status === "SUBSCRIBED") void loadAll();
    });

    const poll = setInterval(() => void loadAll(), 5000);

    return () => {
      alive = false;
      clearInterval(poll);
      Object.values(t).forEach(clearTimeout);
      supabase.removeChannel(channel);
    };
  }, [code, meId, loadAll, reload, applyRoom]);

  return {
    room,
    players,
    submissions,
    ratings,
    boards,
    images,
    loading,
    notFound,
    error,
    refresh: loadAll,
    optimistic,
  };
}
