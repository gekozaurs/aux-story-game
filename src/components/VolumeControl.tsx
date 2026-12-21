"use client";

import { memo, useSyncExternalStore } from "react";
import { Volume, Volume1, Volume2, VolumeX } from "lucide-react";
import { isCoarsePointer, setVolume, useVolume } from "@/lib/volume";
import { kickAudioPlayers } from "@/hooks/useAudioUnlock";

function subscribeCoarse(cb: () => void) {
  const a = window.matchMedia("(pointer: coarse)");
  const b = window.matchMedia("(any-pointer: fine)");
  a.addEventListener("change", cb);
  b.addEventListener("change", cb);
  return () => {
    a.removeEventListener("change", cb);
    b.removeEventListener("change", cb);
  };
}

/**
 * Apple-style volume pill: mute toggle + slider. Saved across rounds and rooms.
 * On phones the slider is hidden (the hardware buttons own the level; iOS
 * ignores the player's volume anyway) and only the sound on/off toggle stays.
 */
function VolumeControl() {
  const { volume, muted } = useVolume();
  const coarse = useSyncExternalStore(subscribeCoarse, isCoarsePointer, () => false);
  const silent = muted || volume === 0;
  const Icon = silent ? VolumeX : volume < 34 ? Volume : volume < 67 ? Volume1 : Volume2;
  const shown = silent ? 0 : volume;

  if (coarse) {
    return (
      <button
        type="button"
        onClick={() => {
          setVolume({ muted: !silent, volume: silent && volume === 0 ? 100 : volume });
          // Unmuting a phone has to happen inside this tap (iOS), not in an effect
          if (silent) kickAudioPlayers();
        }}
        aria-label="Sound"
        aria-pressed={!silent}
        className="immersive glass-float flex h-10 items-center gap-2 rounded-full pl-3 pr-4 text-sm font-semibold text-white"
      >
        {silent ? <VolumeX size={17} aria-hidden /> : <Volume2 size={17} aria-hidden />}
        {silent ? "Sound off" : "Sound on"}
      </button>
    );
  }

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
