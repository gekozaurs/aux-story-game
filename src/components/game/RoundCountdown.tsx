"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Wall-clock countdown that starts once on mount.
 *
 * - The start time is captured a single time in a ref, so re-renders (the room
 *   page re-renders often) never reset or skew it.
 * - One timeout fires `onExpire` (latest callback via ref); a 100 ms interval
 *   only refreshes the display.
 * - `cancel()` clears both, and unmount clears both.
 */
export function useCountdown(durationMs: number, onExpire: () => void) {
  const onExpireRef = useRef(onExpire);
  useEffect(() => {
    onExpireRef.current = onExpire;
  });

  const startRef = useRef<number | null>(null);
  const timeoutRef = useRef<number | null>(null);
  const intervalRef = useRef<number | null>(null);
  const [remaining, setRemaining] = useState(durationMs);
  const [cancelled, setCancelled] = useState(false);

  const clear = useCallback(() => {
    if (timeoutRef.current !== null) window.clearTimeout(timeoutRef.current);
    if (intervalRef.current !== null) window.clearInterval(intervalRef.current);
    timeoutRef.current = null;
    intervalRef.current = null;
  }, []);

  useEffect(() => {
    // Captured once; StrictMode's dev re-run keeps the first start time.
    if (startRef.current === null) startRef.current = Date.now();
    const start = startRef.current;
    const left = () => Math.max(0, durationMs - (Date.now() - start));

    intervalRef.current = window.setInterval(() => setRemaining(left()), 100);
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
  /** e.g. "Next round" / "Final reveal" */
  label: string;
  /** Frozen state text (skipped / advancing) */
  status?: string | null;
  /** Shown once the timer ran out but the phase hasn't moved yet */
  overdue?: string | null;
}

/** Big seconds numeral in a progress ring + a draining bar (transform-only). */
export default function RoundCountdown({ remaining, durationMs, label, status, overdue }: Props) {
  const secs = Math.ceil(remaining / 1000);
  const frac = Math.max(0, Math.min(1, remaining / durationMs));
  const R = 22;
  const C = 2 * Math.PI * R;

  return (
    <div
      className="chip relative flex items-center gap-4 overflow-hidden rounded-2xl p-3 pr-4"
      role="timer"
      aria-live="off"
      aria-label={`${label} in ${secs} seconds`}
    >
      <div className="relative h-14 w-14 shrink-0">
        <svg viewBox="0 0 56 56" className="absolute inset-0 -rotate-90" aria-hidden>
          <circle cx="28" cy="28" r={R} fill="none" stroke="var(--line)" strokeWidth="5" />
          <circle
            cx="28"
            cy="28"
            r={R}
            fill="none"
            stroke="var(--edge)"
            strokeWidth="5"
            strokeLinecap="round"
            strokeDasharray={C}
            strokeDashoffset={C * (1 - frac)}
            style={{ transition: "stroke-dashoffset 100ms linear" }}
          />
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
            className="h-full origin-left rounded-full bg-edge shadow-[0_0_10px_var(--glow)]"
            style={{ transform: `scaleX(${frac})`, transition: "transform 100ms linear" }}
          />
        </div>
      </div>
    </div>
  );
}
