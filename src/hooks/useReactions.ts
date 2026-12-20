"use client";

import { useCallback, useEffect, useRef } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import { REACTIONS, type Reaction } from "@/types/game";

const MIN_GAP_MS = 90; // per-sender rate limit
/** Hard cap on live particles; the oldest is recycled when a new one arrives */
const MAX_ON_SCREEN = 24;

/**
 * Floating emoji reactions, synced to everyone in the room with Supabase
 * Realtime Broadcast (nothing is written to the database).
 *
 * Rendering is imperative on purpose: each emoji is one <span> animated with
 * the Web Animations API (transform + opacity only, so it runs on the
 * compositor) and removed when its animation finishes. No React state per
 * particle, so a burst of 20 taps causes zero re-renders.
 */
export function useReactions(code: string, enabled: boolean) {
  const layerRef = useRef<HTMLDivElement>(null);
  const channelRef = useRef<RealtimeChannel | null>(null);
  const lastSent = useRef(0);

  const spawn = useCallback((emoji: Reaction) => {
    const layer = layerRef.current;
    if (!layer) return;
    while (layer.childElementCount >= MAX_ON_SCREEN) layer.firstElementChild?.remove();

    const el = document.createElement("span");
    el.textContent = emoji;
    el.setAttribute("aria-hidden", "true");
    el.className = "reaction-particle";
    el.style.left = `${15 + Math.random() * 70}%`;
    layer.appendChild(el);

    const rise = Math.max(240, layer.clientHeight * 0.62);
    const drift = (Math.random() - 0.5) * 70; // gentle sideways sway
    const duration = 2100 + Math.random() * 500; // varied, so bursts don't move in lockstep

    const anim = el.animate(
          [
            { opacity: 0, transform: "translate3d(0, 0, 0) scale(0.6)" },
            { opacity: 1, transform: `translate3d(${drift * 0.35}px, ${-rise * 0.1}px, 0) scale(1.12)`, offset: 0.12 },
            { opacity: 1, transform: `translate3d(${-drift * 0.3}px, ${-rise * 0.5}px, 0) scale(1)`, offset: 0.55 },
            { opacity: 0, transform: `translate3d(${drift}px, ${-rise}px, 0) scale(0.92)` },
          ],
          // One ease-out over the whole flight: quick lift, slow float away
          { duration, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "forwards" }
        );
    anim.onfinish = () => el.remove();
    anim.oncancel = () => el.remove();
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

  return { layerRef, send };
}
