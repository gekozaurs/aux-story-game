"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import {
  DEFAULT_SETTINGS,
  type Player,
  type Rating,
  type Room,
  type RoomBoard,
  type Submission,
} from "@/types/game";

const arr = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

/** Fills in defaults so the UI still works if the SQL migration hasn't run yet */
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
  }));

/**
 * Loads a room and keeps it live through Supabase Realtime.
 * Rooms apply the pushed row directly; the other tables refetch (they are tiny).
 * A 5s poll is a safety net in case a websocket message is ever missed.
 */
export function useRoom(code: string) {
  const [room, setRoom] = useState<Room | null>(null);
  const [players, setPlayers] = useState<Player[]>([]);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [ratings, setRatings] = useState<Rating[]>([]);
  const [boards, setBoards] = useState<RoomBoard[]>([]);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef<Record<string, number>>({});

  const guard = useCallback(
    async <T>(
      key: string,
      run: () => PromiseLike<{ data: T | null; error: unknown }>,
      apply: (d: T) => void
    ) => {
      const n = (seq.current[key] = (seq.current[key] ?? 0) + 1);
      const res = await run();
      if (res.error || res.data === null || seq.current[key] !== n) return;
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
      setNotFound(true);
      setRoom(null);
      return;
    }
    setNotFound(false);
    setError(null);
    setRoom(normalizeRoom(data as Room));
  }, [code]);

  const loadPlayers = useCallback(
    () =>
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
    [code, guard]
  );

  const loadSubs = useCallback(
    () =>
      guard<Submission[]>(
        "subs",
        () => supabase.from("submissions").select("*").eq("room_code", code),
        (d) => setSubmissions(normalizeSubs(d))
      ),
    [code, guard]
  );

  const loadRatings = useCallback(
    () =>
      guard<Rating[]>(
        "ratings",
        () => supabase.from("ratings").select("*").eq("room_code", code),
        setRatings
      ),
    [code, guard]
  );

  const loadBoards = useCallback(
    () =>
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
    [code, guard]
  );

  const loadAll = useCallback(async () => {
    await Promise.all([loadRoom(), loadPlayers(), loadSubs(), loadRatings(), loadBoards()]);
  }, [loadRoom, loadPlayers, loadSubs, loadRatings, loadBoards]);

  useEffect(() => {
    if (!code) return;
    let alive = true;
    loadAll().finally(() => {
      if (alive) setLoading(false);
    });

    const channel = supabase
      .channel(`room-${code}-${Math.random().toString(36).slice(2, 7)}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "rooms", filter: `code=eq.${code}` },
        (payload) => {
          if (payload.eventType === "DELETE") {
            setNotFound(true);
            setRoom(null);
            return;
          }
          setRoom(normalizeRoom(payload.new as unknown as Room));
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "players", filter: `room_code=eq.${code}` },
        () => void loadPlayers()
      )
      // Deletes can't be filtered by Supabase, so listen to all and just refetch
      .on(
        "postgres_changes",
        { event: "DELETE", schema: "public", table: "players" },
        () => void loadPlayers()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "submissions", filter: `room_code=eq.${code}` },
        () => void loadSubs()
      )
      .on(
        "postgres_changes",
        { event: "DELETE", schema: "public", table: "submissions" },
        () => void loadSubs()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "ratings", filter: `room_code=eq.${code}` },
        () => void loadRatings()
      )
      .on(
        "postgres_changes",
        { event: "DELETE", schema: "public", table: "ratings" },
        () => void loadRatings()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "room_boards", filter: `room_code=eq.${code}` },
        () => void loadBoards()
      )
      .on(
        "postgres_changes",
        { event: "DELETE", schema: "public", table: "room_boards" },
        () => void loadBoards()
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") void loadAll();
      });

    const poll = setInterval(() => void loadAll(), 5000);

    return () => {
      alive = false;
      clearInterval(poll);
      supabase.removeChannel(channel);
    };
  }, [code, loadAll, loadPlayers, loadSubs, loadRatings, loadBoards]);

  return {
    room,
    players,
    submissions,
    ratings,
    boards,
    loading,
    notFound,
    error,
    refresh: loadAll,
  };
}
