"use client";

import { memo, useRef, useState, useSyncExternalStore } from "react";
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

/** The story's side rail is beside the card from this width (Tailwind `lg`) */
export const RAIL_QUERY = "(min-width: 1024px)";
function subscribeRail(cb: () => void) {
  const m = window.matchMedia(RAIL_QUERY);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
}
/** True when the story's controls sit in a vertical rail beside the card */
export function useSideRail() {
  return useSyncExternalStore(subscribeRail, () => window.matchMedia(RAIL_QUERY).matches, () => false);
}

type Orientation = "horizontal" | "vertical";

/**
 * Volume: mute sticker + sticker slider. Saved across rounds and rooms.
 * On phones / tablets the slider is hidden (hardware buttons own the level;
 * iOS ignores the player's volume anyway) and only the sound on/off toggle stays.
 * `orientation="vertical"` for the side rail beside the story.
 */
function VolumeControl({ orientation = "horizontal" }: { orientation?: Orientation }) {
  const { volume, muted } = useVolume();
  const coarse = useSyncExternalStore(subscribeCoarse, isCoarsePointer, () => false);
  const silent = muted || volume === 0;
  const Icon = silent ? VolumeX : volume < 34 ? Volume : volume < 67 ? Volume1 : Volume2;
  const shown = silent ? 0 : volume;
  const vertical = orientation === "vertical";

  if (coarse) {
    const toggle = () => {
      setVolume({ muted: !silent, volume: silent && volume === 0 ? 100 : volume });
      // Unmuting a phone has to happen inside this tap (iOS), not in an effect
      if (silent) kickAudioPlayers();
    };
    return vertical ? (
      <button
        type="button"
        onClick={toggle}
        aria-label="Sound"
        aria-pressed={!silent}
        className="vol-mute vol-mute-lg"
        data-off={silent || undefined}
      >
        {silent ? <VolumeX size={22} strokeWidth={2.6} aria-hidden /> : <Volume2 size={22} strokeWidth={2.6} aria-hidden />}
      </button>
    ) : (
      <button
        type="button"
        onClick={toggle}
        aria-label="Sound"
        aria-pressed={!silent}
        className="vol-pill flex h-11 items-center gap-2 rounded-full pl-1.5 pr-4 text-sm font-bold"
      >
        <span className="vol-mute" data-off={silent || undefined} aria-hidden>
          {silent ? <VolumeX size={16} strokeWidth={2.6} /> : <Volume2 size={16} strokeWidth={2.6} />}
        </span>
        {silent ? "Sound off" : "Sound on"}
      </button>
    );
  }

  const mute = (
    <button
      type="button"
      onClick={() => setVolume({ muted: !silent, volume: silent && volume === 0 ? 60 : volume })}
      aria-label={silent ? "Unmute" : "Mute"}
      aria-pressed={silent}
      className="vol-mute"
      data-off={silent || undefined}
    >
      <Icon size={16} strokeWidth={2.6} aria-hidden />
    </button>
  );

  return (
    <div
      className={
        vertical
          ? "vol-pill flex w-14 flex-col-reverse items-center gap-3 rounded-full px-1.5 pt-4 pb-1.5"
          : "vol-pill flex w-full max-w-[16.25rem] items-center gap-3 rounded-full py-1.5 pr-4 pl-1.5"
      }
    >
      {mute}
      <StickerSlider
        value={shown}
        orientation={orientation}
        label="Volume"
        onChange={(v) => setVolume({ volume: v, muted: v === 0 })}
        className={vertical ? "h-36" : "min-w-0 flex-1"}
      />
    </div>
  );
}

/**
 * Chunky sticker slider: ink-bordered track, spot-color fill, a cream thumb
 * with a hard shadow. Pointer-captured drag (1:1, never loses the finger),
 * jump-to-tap on the track, full keyboard support. Only transforms animate.
 */
function StickerSlider({
  value,
  onChange,
  orientation,
  label,
  className = "",
}: {
  value: number;
  onChange: (v: number) => void;
  orientation: Orientation;
  label: string;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const vertical = orientation === "vertical";

  const fromPointer = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const f = vertical ? (r.bottom - e.clientY) / r.height : (e.clientX - r.left) / r.width;
    return Math.round(Math.min(1, Math.max(0, f)) * 100);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 10 : 5;
    const next =
      e.key === "ArrowUp" || e.key === "ArrowRight"
        ? value + step
        : e.key === "ArrowDown" || e.key === "ArrowLeft"
        ? value - step
        : e.key === "PageUp"
        ? value + 20
        : e.key === "PageDown"
        ? value - 20
        : e.key === "Home"
        ? 0
        : e.key === "End"
        ? 100
        : null;
    if (next === null) return;
    e.preventDefault();
    onChange(Math.min(100, Math.max(0, next)));
  };

  return (
    <div
      ref={ref}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-orientation={orientation}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value}
      aria-valuetext={value === 0 ? "Muted" : `${value}%`}
      data-dragging={dragging || undefined}
      data-orientation={orientation}
      onKeyDown={onKeyDown}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault(); // no text selection / focus scroll mid-drag
        ref.current?.focus({ preventScroll: true });
        e.currentTarget.setPointerCapture(e.pointerId);
        setDragging(true);
        onChange(fromPointer(e));
      }}
      onPointerMove={(e) => {
        if (dragging) onChange(fromPointer(e));
      }}
      onPointerUp={() => setDragging(false)}
      onPointerCancel={() => setDragging(false)}
      onLostPointerCapture={() => setDragging(false)}
      className={`sticker-slider ${className}`}
      style={{ "--v": value / 100 } as React.CSSProperties}
    >
      <span className="sticker-slider-track" aria-hidden>
        <span className="sticker-slider-fill" />
      </span>
      <span className="sticker-slider-thumb" aria-hidden />
    </div>
  );
}

export default memo(VolumeControl);
