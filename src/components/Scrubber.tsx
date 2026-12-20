"use client";

import { useMemo, useRef } from "react";
import { fmtTime } from "@/lib/utils";

interface Props {
  duration: number;
  snippetSec: number;
  startSec: number;
  seed: string;
  onChange: (sec: number) => void;
  onCommit: (sec: number) => void;
}

const BARS = 56;

function makeBars(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let s = h >>> 0;
  const rnd = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  return Array.from({ length: BARS }, (_, i) => {
    const wave = 0.5 + 0.5 * Math.sin(i * 0.45 + rnd() * 2);
    return 0.25 + 0.75 * (0.45 * wave + 0.55 * rnd());
  });
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Instagram-style waveform with a draggable window showing the chosen snippet */
export default function Scrubber({
  duration,
  snippetSec,
  startSec,
  seed,
  onChange,
  onCommit,
}: Props) {
  const bars = useMemo(() => makeBars(seed), [seed]);
  const trackRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const maxStart = Math.max(0, duration - snippetSec);

  const secFromX = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return startSec;
    const ratio = clamp((clientX - rect.left) / rect.width, 0, 1);
    return clamp(Math.round(ratio * duration - snippetSec / 2), 0, maxStart);
  };

  if (duration <= snippetSec) {
    return (
      <p className="rounded-xl bg-white/5 px-3 py-2 text-xs text-white/60">
        This track is short, so it plays from the very start.
      </p>
    );
  }

  const leftPct = (startSec / duration) * 100;
  const widthPct = (snippetSec / duration) * 100;
  const nudge = (d: number) => {
    const v = clamp(startSec + d, 0, maxStart);
    onChange(v);
    onCommit(v);
  };

  return (
    <div className="glass rounded-2xl p-3">
      <div className="mb-2 flex items-center justify-between text-xs text-white/70">
        <span className="font-semibold text-white">
          {fmtTime(startSec)} – {fmtTime(Math.min(duration, startSec + snippetSec))}
        </span>
        <span>
          {snippetSec}s snippet · track {fmtTime(duration)}
        </span>
      </div>

      <div
        ref={trackRef}
        className="relative h-14 cursor-grab touch-none select-none active:cursor-grabbing"
        style={{ touchAction: "none" }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          dragging.current = true;
          onChange(secFromX(e.clientX));
        }}
        onPointerMove={(e) => {
          if (dragging.current) onChange(secFromX(e.clientX));
        }}
        onPointerUp={(e) => {
          if (!dragging.current) return;
          dragging.current = false;
          onCommit(secFromX(e.clientX));
        }}
        onPointerCancel={() => {
          dragging.current = false;
        }}
      >
        <div className="absolute inset-0 flex items-center gap-[2px]">
          {bars.map((h, i) => {
            const pos = ((i + 0.5) / BARS) * duration;
            const active = pos >= startSec && pos <= startSec + snippetSec;
            return (
              <div
                key={i}
                className={`flex-1 rounded-full ${active ? "bg-white" : "bg-white/25"}`}
                style={{ height: `${h * 100}%` }}
              />
            );
          })}
        </div>
        <div
          className="pointer-events-none absolute inset-y-0 rounded-lg border-2 border-white"
          style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
        />
      </div>

      <div className="mt-2 flex justify-center gap-2 text-xs">
        <button
          onClick={() => nudge(-1)}
          className="rounded-full bg-white/10 px-3 py-1 text-white/80 hover:bg-white/20"
        >
          −1s
        </button>
        <button
          onClick={() => nudge(1)}
          className="rounded-full bg-white/10 px-3 py-1 text-white/80 hover:bg-white/20"
        >
          +1s
        </button>
      </div>
    </div>
  );
}