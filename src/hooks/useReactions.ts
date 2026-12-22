"use client";

import { useCallback, useEffect, useRef } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import { REACTIONS, type Reaction } from "@/types/game";

const MIN_GAP_MS = 90; // between my own taps
/** Others get at most one message per sender in this window. A full room of 8
 *  mashing costs ~32 Realtime messages/s (free tier: 100/s for the whole project). */
const BATCH_MS = 2000;
/** Emoji per message; taps past this only show on the sender's own screen */
const BATCH_MAX = 12;
/** A received batch floats up over this long, not all at once */
const PLAYBACK_MS = 1200;
/** Hard cap on live particles; the oldest is recycled when a new one arrives */
const MAX_ON_SCREEN = 24;

/**
 * Floating emoji reactions, synced to everyone in the room with Supabase
 * Realtime Broadcast (nothing is written to the database).
 *
 * My own taps show instantly. The first tap is sent right away; taps in the
 * next BATCH_MS go out together as one message.
 *
 * Rendering is imperative on purpose: each emoji is one <span> animated with
 * the Web Animations API (transform + opacity only, so it runs on the
 * compositor) and removed when its animation finishes. No React state per
 * particle, so a burst of 20 taps causes zero re-renders.
 */
export function useReactions(code: string, enabled: boolean) {
  const layerRef = useRef<HTMLDivElement>(null);
  const channelRef = useRef<RealtimeChannel | null>(null);
  const lastTap = useRef(0);
  const queue = useRef<Reaction[]>([]);
  /** Running while a batch window is open */
  const windowTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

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
    const playback = new Set<ReturnType<typeof setTimeout>>();
    const channel = supabase
      .channel(`reactions-${code}`, { config: { broadcast: { self: false } } })
      .on("broadcast", { event: "react" }, ({ payload }) => {
        const batch: unknown[] = Array.isArray(payload?.emojis) ? payload.emojis.slice(0, BATCH_MAX) : [];
        batch.forEach((emoji, i) => {
          if (!REACTIONS.includes(emoji as Reaction)) return;
          if (i === 0) return spawn(emoji as Reaction);
          const id = setTimeout(() => {
            playback.delete(id);
            spawn(emoji as Reaction);
          }, (i * PLAYBACK_MS) / batch.length);
          playback.add(id);
        });
      })
      .subscribe();
    channelRef.current = channel;
    return () => {
      channelRef.current = null;
      playback.forEach(clearTimeout);
      if (windowTimer.current) clearTimeout(windowTimer.current);
      windowTimer.current = null;
      queue.current = [];
      supabase.removeChannel(channel);
    };
  }, [code, enabled, spawn]);

  const send = useCallback(
    (emoji: Reaction) => {
      const now = Date.now();
      if (now - lastTap.current < MIN_GAP_MS) return;
      lastTap.current = now;
      spawn(emoji); // show my own instantly
      if (queue.current.length < BATCH_MAX) queue.current.push(emoji);

      const flush = () => {
        windowTimer.current = null;
        if (!queue.current.length) return; // went quiet: the next tap is instant again
        const emojis = queue.current;
        queue.current = [];
        void channelRef.current?.send({ type: "broadcast", event: "react", payload: { emojis } });
        windowTimer.current = setTimeout(flush, BATCH_MS);
      };
      if (!windowTimer.current) flush();
    },
    [spawn]
  );

  return { layerRef, send };
}
