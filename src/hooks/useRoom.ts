"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { SYNC_KEYS, linkRoom, type SyncKey } from "@/lib/roomSync";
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

/* Safety poll. Realtime does the real work: polling only repairs missed events. */
/** How often the poll wakes up, and how often it loads while Realtime is down */
const POLL_BEAT_MS = 5_000;
/** Everyone, while Realtime is connected */
const PLAYER_POLL_MS = 30_000;
/** The host's browser moves the game forward, so it checks sooner */
const HOST_POLL_MS = 10_000;

/** Tables that can change during a phase */
const PHASE_KEYS: Record<Room["phase"], Key[]> = {
  LOBBY: ["room", "players", "boards", "images"],
  SUBMISSION: ["room", "players", "subs"],
  VOTING: ["room", "players", "subs", "ratings"],
  ROUND_RESULTS: ["room", "players", "subs", "ratings"],
  GAME_OVER: ["room", "players", "subs", "ratings"],
};

/** What the host needs to decide when to move on */
const HOST_KEYS: Record<Room["phase"], Key[]> = {
  LOBBY: ["room", "players"],
  SUBMISSION: ["room", "players", "subs"],
  VOTING: ["room", "players", "ratings"],
  ROUND_RESULTS: ["room", "players"],
  GAME_OVER: ["room", "players"],
};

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
 * - A slow safety poll repairs missed events (faster while Realtime is down).
 *   Hidden tabs skip it, except the host's, and catch up when they return.
 * - Identical refetches don't re-render anything.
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

  /** The room row as last received (null until loaded) */
  const lastRow = useRef<Room | null>(null);
  /** The room doesn't exist (any more): nothing left to poll */
  const gone = useRef(false);
  /** A load failed: retry on the next beat instead of waiting for the slow poll */
  const retry = useRef(false);

  /** Only re-render when the room row actually changed */
  const applyRoom = useCallback((r: Room) => {
    if (pending.current.room) return; // local optimistic state is newer
    const json = JSON.stringify(r);
    if (lastJson.current.room === json) return;
    lastJson.current.room = json;
    const prev = lastRow.current;
    lastRow.current = r;
    // Photo skipped: this round's picks were deleted. Drop them now, so nobody
    // looks locked in on the new photo while the reload is on its way.
    if (
      prev?.phase === "SUBMISSION" &&
      r.phase === "SUBMISSION" &&
      prev.round === r.round &&
      prev.image_url !== r.image_url
    ) {
      seq.current.subs = (seq.current.subs ?? 0) + 1; // ignore a load already under way
      lastJson.current.subs = "";
      setSubmissions((cur) => cur.filter((s) => s.round !== r.round));
    }
    setRoom(normalizeRoom(r));
  }, []);

  const dropRoom = useCallback(() => {
    lastJson.current.room = "";
    lastRow.current = null;
    gone.current = true;
    setNotFound(true);
    setRoom(null);
  }, []);

  const guard = useCallback(
    async <T>(
      key: Key,
      run: () => PromiseLike<{ data: T | null; error: unknown }>,
      apply: (d: T) => void
    ) => {
      const n = (seq.current[key] = (seq.current[key] ?? 0) + 1);
      const res = await run();
      if (seq.current[key] !== n) return;
      if (res.error || res.data === null) {
        retry.current = true;
        return;
      }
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
      retry.current = true;
      setError(err.message);
      return;
    }
    if (!data) {
      dropRoom();
      return;
    }
    gone.current = false;
    setNotFound(false);
    setError(null);
    applyRoom(data as Room);
  }, [code, applyRoom, dropRoom]);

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

  // Coalesce realtime bursts (e.g. everyone rating at the same moment)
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

  // New phase, round or photo: rows may have been deleted along with it (play
  // again, skipped photo), and deletes aren't pushed to us. Reload them.
  const phase = room?.phase;
  const stage = room ? `${room.phase}|${room.round}|${room.image_url}` : "";
  const lastStage = useRef("");
  useEffect(() => {
    if (!phase || lastStage.current === stage) return;
    const first = !lastStage.current;
    lastStage.current = stage;
    if (first) return; // the initial load covers it
    const keys: Key[] = phase === "LOBBY" ? ["subs", "ratings", "boards", "images"] : ["subs", "ratings"];
    for (const key of keys) reload(key, 0);
  }, [phase, stage, reload]);

  useEffect(() => {
    if (!code) return;
    let alive = true;
    /** Realtime is connected */
    let live = false;
    let lastFull = Date.now();
    let lastHost = lastFull;

    const load = (keys: Key[]) => {
      for (const key of keys) void loaders[key]();
    };
    /** Everything that can change right now (or all of it, after a failed load) */
    const loadPhase = () => {
      lastFull = lastHost = Date.now();
      const all = retry.current;
      retry.current = false;
      load(all ? (Object.keys(loaders) as Key[]) : PHASE_KEYS[lastRow.current?.phase ?? "VOTING"]);
    };
    const t = timers.current;
    loadAll().finally(() => {
      if (alive) setLoading(false);
    });

    let channel = supabase
      // Same name for everyone: "refetch" broadcasts travel on it too
      .channel(`room-${code}`, { config: { broadcast: { self: false } } })
      .on("broadcast", { event: "refetch" }, ({ payload }) => {
        const keys: unknown = payload?.keys;
        if (!Array.isArray(keys)) return;
        for (const key of SYNC_KEYS) if (keys.includes(key)) reload(key);
      })
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "rooms", filter: `code=eq.${code}` },
        (payload) => {
          // Newer than any load still under way, which must not undo it
          seq.current.room = (seq.current.room ?? 0) + 1;
          if (payload.eventType === "DELETE") {
            dropRoom();
            return;
          }
          // Merged, because Postgres can leave large unchanged columns out
          applyRoom({ ...lastRow.current, ...(payload.new as unknown as Room) });
        }
      );

    const tables: [string, Key][] = [
      ["players", "players"],
      ["submissions", "subs"],
      ["ratings", "ratings"],
      ["room_boards", "boards"],
    ];
    // Deletes can't be filtered by room, so they aren't listened to: see roomSync
    for (const [table, key] of tables) {
      channel = channel.on(
        "postgres_changes",
        { event: "*", schema: "public", table, filter: `room_code=eq.${code}` },
        () => reload(key)
      );
    }
    if (meId) {
      channel = channel.on(
        "postgres_changes",
        { event: "*", schema: "public", table: "room_images", filter: `added_by=eq.${meId}` },
        () => reload("images")
      );
    }

    channel.subscribe((status) => {
      live = status === "SUBSCRIBED";
      if (!live || !alive) return;
      // Catch up on what changed before we were listening. Database events can
      // start flowing a moment after this, so check once more on the next beat.
      loadPhase();
      lastFull -= PLAYER_POLL_MS - POLL_BEAT_MS;
    });

    const unlink = linkRoom({
      refetch: (keys) => keys.forEach((key) => reload(key)),
      send: (keys: SyncKey[]) =>
        void channel.send({ type: "broadcast", event: "refetch", payload: { keys } }).catch(() => {}),
    });

    const poll = setInterval(() => {
      if (gone.current) return;
      const row = lastRow.current;
      const isHost = Boolean(meId && row?.host_id === meId);
      if (document.hidden && !isHost) return;
      const now = Date.now();
      const due = (last: number, every: number) => now - last >= every - POLL_BEAT_MS / 2;
      if (!live || retry.current || due(lastFull, PLAYER_POLL_MS)) {
        loadPhase();
      } else if (row && isHost && due(lastHost, HOST_POLL_MS)) {
        lastHost = now;
        load(HOST_KEYS[row.phase]);
      }
    }, POLL_BEAT_MS);

    const catchUp = () => {
      if (!document.hidden && !gone.current) loadPhase();
    };
    document.addEventListener("visibilitychange", catchUp);
    window.addEventListener("online", catchUp);

    return () => {
      alive = false;
      clearInterval(poll);
      document.removeEventListener("visibilitychange", catchUp);
      window.removeEventListener("online", catchUp);
      unlink();
      Object.values(t).forEach(clearTimeout);
      supabase.removeChannel(channel);
    };
  }, [code, meId, loadAll, loaders, reload, applyRoom, dropRoom]);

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
