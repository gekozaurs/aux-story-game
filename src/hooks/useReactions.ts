"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import { REACTIONS, type Reaction } from "@/types/game";

export interface Burst {
  id: number;
  emoji: Reaction;
  /** Horizontal start position, 0..1 */
  x: number;
  /** Small random sideways drift, px */
  drift: number;
}

const LIFETIME_MS = 2600;
const MIN_GAP_MS = 90; // per-sender rate limit
const MAX_ON_SCREEN = 60;

let seq = 0;

/**
 * Floating emoji reactions, synced to everyone in the room with Supabase
 * Realtime Broadcast. Nothing is written to the database.
 */
export function useReactions(code: string, enabled: boolean) {
  const [bursts, setBursts] = useState<Burst[]>([]);
  const channelRef = useRef<RealtimeChannel | null>(null);
  const lastSent = useRef(0);

  const spawn = useCallback((emoji: Reaction) => {
    const b: Burst = {
      id: ++seq,
      emoji,
      x: 0.15 + Math.random() * 0.7,
      drift: (Math.random() - 0.5) * 80,
    };
    setBursts((list) => [...list.slice(-MAX_ON_SCREEN), b]);
    setTimeout(() => setBursts((list) => list.filter((x) => x.id !== b.id)), LIFETIME_MS);
  }, []);

  useEffect(() => {
    if (!enabled || !code) return;
    const channel = supabase
      .channel(`reactions-${code}`, { config: { broadcast: { self: false } } })
      .on("broadcast", { event: "react" }, ({ payload }) => {
        const emoji = payload?.emoji as Reaction;
        if (REACTIONS.includes(emoji)) spawn(emoji);
      })
      .subscribe();
    channelRef.current = channel;
    return () => {
      channelRef.current = null;
      supabase.removeChannel(channel);
    };
  }, [code, enabled, spawn]);

  const send = useCallback(
    (emoji: Reaction) => {
      const now = Date.now();
      if (now - lastSent.current < MIN_GAP_MS) return;
      lastSent.current = now;
      spawn(emoji); // show my own instantly
      void channelRef.current?.send({ type: "broadcast", event: "react", payload: { emoji } });
    },
    [spawn]
  );

  return { bursts, send };
}
