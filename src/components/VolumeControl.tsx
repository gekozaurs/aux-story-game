"use client";

import { memo } from "react";
import { Volume, Volume1, Volume2, VolumeX } from "lucide-react";
import { setVolume, useVolume } from "@/lib/volume";

/** Apple-style volume pill: mute toggle + slider. Saved across rounds and rooms. */
function VolumeControl() {
  const { volume, muted } = useVolume();
  const silent = muted || volume === 0;
  const Icon = silent ? VolumeX : volume < 34 ? Volume : volume < 67 ? Volume1 : Volume2;
  const shown = silent ? 0 : volume;

  return (
    <div className="immersive glass-float flex w-full max-w-[260px] items-center gap-2.5 rounded-full py-1.5 pl-1.5 pr-4 text-white">
      <button
        onClick={() => setVolume({ muted: !silent, volume: silent && volume === 0 ? 60 : volume })}
        aria-label={silent ? "Unmute" : "Mute"}
        aria-pressed={silent}
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full hover:bg-white/10"
      >
        <Icon size={17} />
      </button>
      <input
        type="range"
        min={0}
        max={100}
        step={1}
        value={shown}
        aria-label="Volume"
        onChange={(e) => {
          const v = Number(e.target.value);
          setVolume({ volume: v, muted: v === 0 });
        }}
        className="vol-range min-w-0 flex-1"
        style={{ "--val": `${shown}%` } as React.CSSProperties}
      />
    </div>
  );
}

export default memo(VolumeControl);
