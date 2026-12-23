"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Wall-clock countdown that starts once on mount.
 *
 * - The start time is captured a single time in a ref, so re-renders (the room
 *   page re-renders often) never reset or skew it.
 * - One timeout fires `onExpire` (latest callback via ref); another updates the
 *   display each time the whole second changes. The ring and bar are CSS.
 * - `cancel()` clears both, and unmount clears both.
 */
export function useCountdown(durationMs: number, onExpire: () => void) {
  const onExpireRef = useRef(onExpire);
  useEffect(() => {
    onExpireRef.current = onExpire;
  });

  const startRef = useRef<number | null>(null);
  const timeoutRef = useRef<number | null>(null);
  const tickRef = useRef<number | null>(null);
  const [remaining, setRemaining] = useState(durationMs);
  const [cancelled, setCancelled] = useState(false);

  const clear = useCallback(() => {
    if (timeoutRef.current !== null) window.clearTimeout(timeoutRef.current);
    if (tickRef.current !== null) window.clearTimeout(tickRef.current);
    timeoutRef.current = null;
    tickRef.current = null;
  }, []);

  useEffect(() => {
    // Captured once; StrictMode's dev re-run keeps the first start time.
    if (startRef.current === null) startRef.current = Date.now();
    const start = startRef.current;
    const left = () => Math.max(0, durationMs - (Date.now() - start));

    // Sleep until the shown (rounded up) second changes. Aimed at the clock every
    // time, so late timers never add up.
    const tick = () => {
      const ms = left();
      setRemaining(ms);
      if (ms > 0) tickRef.current = window.setTimeout(tick, Math.max(1, ms - (Math.ceil(ms / 1000) - 1) * 1000));
    };
    const first = left();
    tickRef.current = window.setTimeout(tick, Math.max(1, first - (Math.ceil(first / 1000) - 1) * 1000));
    timeoutRef.current = window.setTimeout(() => {
      clear();
      setRemaining(0);
      onExpireRef.current();
    }, left());
    return clear;
  }, [durationMs, clear]);

  const cancel = useCallback(() => {
    clear();
    setCancelled(true);
  }, [clear]);

  return { remaining, expired: remaining <= 0, cancelled, cancel };
}

interface Props {
  remaining: number;
  durationMs: number;
  /** Cancelled: the ring and bar hold where they are */
  paused?: boolean;
  /** e.g. "Next round" / "Final reveal" */
  label: string;
  /** Frozen state text (skipped / advancing) */
  status?: string | null;
  /** Shown once the timer ran out but the phase hasn't moved yet */
  overdue?: string | null;
}

/**
 * Big seconds numeral in a progress ring + a draining bar. Both drain with CSS
 * keyframes that start on mount (`rc-*` in globals.css), transforms only: the
 * ring is two half circles, each turning out of sight behind its own half.
 */
export default function RoundCountdown({ remaining, durationMs, paused = false, label, status, overdue }: Props) {
  const secs = Math.ceil(remaining / 1000);
  const arc = { fill: "none", stroke: "var(--edge)", strokeWidth: 5 } as const;

  return (
    <div
      className="chip relative flex items-center gap-4 overflow-hidden rounded-2xl p-3 pr-4"
      role="timer"
      aria-live="off"
      aria-label={`${label} in ${secs} seconds`}
      style={
        {
          "--rc-ms": `${durationMs}ms`,
          // Ran out: let it finish draining even if cancelled on the last frame
          "--rc-play": paused && remaining > 0 ? "paused" : "running",
        } as React.CSSProperties
      }
    >
      <div className="relative h-14 w-14 shrink-0">
        <svg viewBox="0 0 56 56" className="absolute inset-0" aria-hidden>
          <circle cx="28" cy="28" r="22" fill="none" stroke="var(--line)" strokeWidth="5" />
        </svg>
        <span className="rc-half rc-half-right" aria-hidden>
          <svg viewBox="0 0 56 56" className="rc-arc-right">
            <path d="M28 6 A22 22 0 0 1 28 50" {...arc} />
          </svg>
        </span>
        <span className="rc-half" aria-hidden>
          <svg viewBox="0 0 56 56" className="rc-arc-left">
            <path d="M28 50 A22 22 0 0 1 28 6" {...arc} />
          </svg>
        </span>
        {/* Round ends: one stays at the top, one leads the draining edge */}
        <svg viewBox="0 0 56 56" className="rc-cap absolute inset-0" aria-hidden>
          <circle cx="28" cy="6" r="2.5" fill="var(--edge)" />
        </svg>
        <svg viewBox="0 0 56 56" className="rc-tip absolute inset-0" aria-hidden>
          <circle cx="28" cy="6" r="2.5" fill="var(--edge)" />
        </svg>
        <span className="absolute inset-0 flex items-center justify-center font-display text-2xl tabular-nums">
          {secs}
        </span>
      </div>

      <div className="min-w-0 flex-1">
        <p className="kicker text-white/55">Auto-advance</p>
        <p className="display truncate text-xl">
          {status ?? (remaining > 0 ? `${label} in ${secs}s` : overdue ?? `${label}…`)}
        </p>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--line)]">
          <div
            className="rc-bar h-full origin-left rounded-full bg-edge shadow-[0_0_10px_var(--glow)]"
          />
        </div>
      </div>
    </div>
  );
}
