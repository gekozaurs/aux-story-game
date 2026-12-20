"use client";

import { Music2 } from "lucide-react";
import { fmtTime } from "@/lib/utils";

interface Props {
  track: { title: string; artist: string; thumbnail: string } | null;
  playing: boolean;
  elapsed: number;
  snippetSec: number;
}

function Equalizer({ playing }: { playing: boolean }) {
  return (
    <div className="flex h-5 items-end gap-[3px]">
      {[0, 0.25, 0.5, 0.12].map((d, i) => (
        <span
          key={i}
          className="eq-bar block h-full w-[3px] rounded-full bg-white"
          style={{
            animationDelay: `${d}s`,
            animationPlayState: playing ? "running" : "paused",
          }}
        />
      ))}
    </div>
  );
}

export default function MusicSticker({ track, playing, elapsed, snippetSec }: Props) {
  if (!track) {
    return (
      <div className="glass-strong flex w-[86%] items-center gap-3 rounded-2xl p-3 text-white shadow-xl">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/20">
          <Music2 size={20} />
        </div>
        <div className="text-sm font-semibold">Pick a song...</div>
      </div>
    );
  }

  const pct = Math.min(100, Math.max(0, (elapsed / snippetSec) * 100));
  const remaining = Math.max(0, snippetSec - elapsed);

  return (
    <div className="glass-strong flex w-[86%] items-center gap-3 rounded-2xl p-2.5 pr-3.5 text-white shadow-xl">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={track.thumbnail}
        alt=""
        className="h-11 w-11 shrink-0 rounded-xl object-cover"
        draggable={false}
      />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-semibold leading-tight">{track.title}</p>
        <p className="truncate text-[11px] leading-tight text-white/80">{track.artist}</p>
        <div className="mt-1.5 flex items-center gap-2">
          <div className="h-[3px] flex-1 overflow-hidden rounded-full bg-white/30">
            <div
              className="h-full rounded-full bg-white transition-[width] duration-200 ease-linear"
              style={{ width: `${pct}%` }}
            />
          </div>
          <span className="text-[10px] tabular-nums text-white/80">
            -{fmtTime(remaining)}
          </span>
        </div>
      </div>
      <Equalizer playing={playing} />
    </div>
  );
}