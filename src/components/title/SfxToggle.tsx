"use client";

import { memo, useSyncExternalStore } from "react";
import { Volume2, VolumeX } from "lucide-react";
import { click, getMuted, getMutedServer, setMuted, subscribeMuted } from "@/lib/sfx";

/** Title-screen sound effects on/off, persisted. Hydrates as "on", then reads storage. */
export function useSfxMuted() {
  return useSyncExternalStore(subscribeMuted, getMuted, getMutedServer);
}

/**
 * Round arcade key (same look as the theme toggle next to it). Both icons
 * stay mounted and cross-fade, so rapid taps reverse mid-flight.
 */
function SfxToggle({ className = "" }: { className?: string }) {
  const muted = useSfxMuted();
  const icon = "absolute transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)]";
  return (
    <button
      type="button"
      onClick={() => {
        setMuted(!muted);
        // Turning sound on confirms itself (this click is the unlocking gesture)
        if (muted) click();
      }}
      aria-label="Sound effects"
      aria-pressed={!muted}
      title={muted ? "Sound effects off" : "Sound effects on"}
      className={`relative flex h-9 w-9 items-center justify-center overflow-hidden rounded-full ${className}`}
    >
      <Volume2
        size={17}
        aria-hidden
        className={`${icon} ${muted ? "scale-50 opacity-0" : "scale-100 opacity-100"}`}
      />
      <VolumeX
        size={17}
        aria-hidden
        className={`${icon} ${muted ? "scale-100 opacity-100" : "scale-50 opacity-0"}`}
      />
    </button>
  );
}

export default memo(SfxToggle);
