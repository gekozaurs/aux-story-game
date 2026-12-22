"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";

/**
 * Persistent room chat (public.room_messages, see supabase/standalone/room_chat.sql).
 *
 * - Live: Realtime postgres_changes INSERTs for this room.
 * - Fetch: the newest HISTORY messages, once the channel is subscribed and
 *   again after every reconnect (tab woke up, network blip), so nothing is missed.
 * - Send is optimistic: the bubble shows at once, then swaps for the stored row.
 *
 * Lives on the room page (outside the phase screens), so the channel and the
 * history survive Lobby → Submit → Voting → Results without reloading.
 */

export interface ChatMessage {
  id: string;
  room_id: string;
  player_id: string | null;
  player_name: string;
  body: string;
  created_at: string;
  /** Local only: still on its way to the server / failed to send */
  pending?: boolean;
  failed?: boolean;
}

export const CHAT_MAX_LEN = 500;
const HISTORY = 150;

/** Table missing (snippet not run yet): PostgREST / Postgres codes */
const MISSING = new Set(["42P01", "PGRST205", "PGRST202"]);

const byTime = (a: ChatMessage, b: ChatMessage) =>
  a.created_at === b.created_at ? a.id.localeCompare(b.id) : a.created_at < b.created_at ? -1 : 1;

/** Server rows win over local copies; pending/failed locals stay at the end */
function merge(local: ChatMessage[], rows: ChatMessage[]): ChatMessage[] {
  const map = new Map<string, ChatMessage>();
  for (const m of local) map.set(m.id, m);
  for (const r of rows) map.set(r.id, r);
  const all = [...map.values()];
  const stored = all.filter((m) => !m.pending && !m.failed).sort(byTime);
  const unsent = all.filter((m) => m.pending || m.failed);
  return [...stored.slice(-HISTORY), ...unsent];
}

export function useRoomChat(code: string, me: { id: string; name: string } | null) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "unavailable" | "error">("loading");
  const enabled = Boolean(code && me);
  const meRef = useRef(me);
  useEffect(() => {
    meRef.current = me;
  });

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from("room_messages")
      .select("*")
      .eq("room_id", code)
      .order("created_at", { ascending: false })
      .limit(HISTORY);
    if (error) {
      setStatus(MISSING.has(error.code ?? "") ? "unavailable" : "error");
      return;
    }
    setMessages((cur) => merge(cur, (data ?? []) as ChatMessage[]));
    setStatus("ready");
  }, [code]);

  useEffect(() => {
    if (!enabled) return;
    const channel = supabase
      .channel(`chat-${code}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "room_messages", filter: `room_id=eq.${code}` },
        ({ new: row }) => setMessages((cur) => merge(cur, [row as ChatMessage]))
      )
      // Fetch once the channel is live (nothing can slip between the two), and
      // again on every re-join after a drop. Realtime down: still load history.
      .subscribe((s) => {
        if (s === "SUBSCRIBED" || s === "CHANNEL_ERROR" || s === "TIMED_OUT") void load();
      });
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [code, enabled, load]);

  const send = useCallback(
    async (text: string, retryId?: string) => {
      const who = meRef.current;
      const body = text.trim().slice(0, CHAT_MAX_LEN);
      if (!who || !body) return;
      const tempId = retryId ?? `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const local: ChatMessage = {
        id: tempId,
        room_id: code,
        player_id: who.id,
        player_name: who.name,
        body,
        created_at: new Date().toISOString(),
        pending: true,
      };
      setMessages((cur) => [...cur.filter((m) => m.id !== tempId), local]);
      const { data, error } = await supabase
        .from("room_messages")
        .insert({ room_id: code, player_id: who.id, player_name: who.name, body })
        .select()
        .single();
      if (error || !data) {
        if (MISSING.has(error?.code ?? "")) setStatus("unavailable");
        setMessages((cur) => cur.map((m) => (m.id === tempId ? { ...m, pending: false, failed: true } : m)));
        return;
      }
      setMessages((cur) => merge(cur.filter((m) => m.id !== tempId), [data as ChatMessage]));
    },
    [code]
  );

  const retry = useCallback(
    (m: ChatMessage) => {
      if (m.failed) void send(m.body, m.id);
    },
    [send]
  );

  return { messages, status, send, retry };
}
