"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import {
  DEFAULT_SETTINGS,
  type Player,
  type Room,
  type Submission,
  type Vote,
} from "@/types/game";

function normalizeRoom(r: Room): Room {
  return {
    ...r,
    settings: { ...DEFAULT_SETTINGS, ...(r.settings ?? {}) },
    history: Array.isArray(r.history) ? r.history : [],
  };
}

/**
 * Loads a room and keeps it live through Supabase Realtime.
 * Rooms apply the pushed row directly; the other tables refetch (they are tiny).
 * A 5s poll is a safety net in case a websocket message is ever missed.
 */
export function useRoom(code: string) {
  const [room, setRoom] = useState<Room | null>(null);
  const [players, setPlayers] = useState<Player[]>([]);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [votes, setVotes] = useState<Vote[]>([]);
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
        setPlayers
      ),
    [code, guard]
  );

  const loadSubs = useCallback(
    () =>
      guard<Submission[]>(
        "subs",
        () => supabase.from("submissions").select("*").eq("room_code", code),
        setSubmissions
      ),
    [code, guard]
  );

  const loadVotes = useCallback(
    () =>
      guard<Vote[]>(
        "votes",
        () => supabase.from("votes").select("*").eq("room_code", code),
        setVotes
      ),
    [code, guard]
  );

  const loadAll = useCallback(async () => {
    await Promise.all([loadRoom(), loadPlayers(), loadSubs(), loadVotes()]);
  }, [loadRoom, loadPlayers, loadSubs, loadVotes]);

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
        { event: "*", schema: "public", table: "votes", filter: `room_code=eq.${code}` },
        () => void loadVotes()
      )
      .on(
        "postgres_changes",
        { event: "DELETE", schema: "public", table: "votes" },
        () => void loadVotes()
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
  }, [code, loadAll, loadPlayers, loadSubs, loadVotes]);

  return {
    room,
    players,
    submissions,
    votes,
    loading,
    notFound,
    error,
    refresh: loadAll,
  };
}