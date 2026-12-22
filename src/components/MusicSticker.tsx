"use client";

import { useState } from "react";
import { Music2 } from "lucide-react";
import { fmtTime } from "@/lib/utils";
import type { StickerPreset } from "@/types/game";

interface Props {
  track: { title: string; artist: string; thumbnail: string } | null;
  playing: boolean;
  elapsed: number;
  snippetSec: number;
  variant?: StickerPreset;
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

function Progress({ elapsed, snippetSec, dark }: { elapsed: number; snippetSec: number; dark?: boolean }) {
  const pct = Math.min(100, Math.max(0, (elapsed / snippetSec) * 100));
  const remaining = Math.max(0, snippetSec - elapsed);
  return (
    <div className="mt-1.5 flex items-center gap-2">
      <div className={`h-[3px] flex-1 overflow-hidden rounded-full ${dark ? "bg-black/15" : "bg-white/30"}`}>
        {/* scaleX, not width: composited, no layout per tick */}
        <div
          data-export-part="bar"
          className={`h-full origin-left rounded-full transition-transform duration-200 ease-linear ${dark ? "bg-black" : "bg-white"}`}
          style={{ transform: `scaleX(${pct / 100})` }}
        />
      </div>
      <span data-export-part="time" className={`text-[10px] tabular-nums ${dark ? "text-black/60" : "text-white/80"}`}>
        -{fmtTime(remaining)}
      </span>
    </div>
  );
}

/* eslint-disable @next/next/no-img-element */

/** YouTube thumbnail URL: base path + file name. hq/sd/default are 4:3 frames
 *  with black letterbox bars baked in; maxres/mq are clean 16:9. */
const YT_RE = /^(https?:\/\/i\d?\.ytimg\.com\/vi(?:_webp)?\/[^/]+\/)[a-z0-9_]+\.(?:jpg|webp)(?:\?.*)?$/i;
const LETTERBOXED = /\/(?:hqdefault|sddefault|default|0|hq\d|sd\d)\.(?:jpg|webp)/i;
/** hq/sd: a 16:9 picture inside a 4:3 frame -> a 4/3 zoom crops the bars off a square */
const BAR_CROP = 4 / 3;

type ArtSize = "sm" | "md" | "lg";
/** Displayed size x max sticker scale x frame size x 3x DPR -> the first size that is >= that */
const CHAIN: Record<ArtSize, string[]> = {
  lg: ["maxresdefault", "sddefault", "hqdefault"], // album card (205px wide)
  md: ["sddefault", "hqdefault"], // vinyl label (56px)
  sm: ["hqdefault"], // pill (28px)
};

/** Highest-res artwork first, falling back down the chain, then the original URL */
function artChain(src: string, size: ArtSize): string[] {
  const m = src.match(YT_RE);
  if (!m) return [src];
  const urls = CHAIN[size].map((n) => `${m[1]}${n}.jpg`);
  return urls.includes(src) ? urls : [...urls, src];
}

/**
 * Crisp square album art. Starts at a resolution >= 2x the biggest it can be
 * shown, drops down the chain when a size doesn't exist (YouTube answers a 404
 * or a 120x90 grey placeholder), and crops the letterbox bars baked into 4:3
 * YouTube thumbnails so the square shows only the picture.
 */
function Art({ src, size, className = "" }: { src: string; size: ArtSize; className?: string }) {
  const chain = artChain(src, size);
  const [fail, setFail] = useState({ src, i: 0 });
  const i = Math.min(fail.src === src ? fail.i : 0, chain.length - 1);
  const url = chain[i];
  const next = () => {
    if (i < chain.length - 1) setFail({ src, i: i + 1 });
  };
  return (
    <span className={`block overflow-hidden ${className}`}>
      <img
        key={url}
        src={url}
        alt=""
        draggable={false}
        decoding="async"
        onError={next}
        onLoad={(e) => {
          const im = e.currentTarget;
          // YouTube's "this size doesn't exist" placeholder
          if (im.naturalWidth <= 120 && im.naturalHeight <= 90) next();
        }}
        className="block h-full w-full object-cover"
        style={YT_RE.test(url) && LETTERBOXED.test(url) ? { transform: `scale(${BAR_CROP})` } : undefined}
      />
    </span>
  );
}

/** Record player: spinning disc with the cover as its label */
function Vinyl({ track, playing }: Props & { track: NonNullable<Props["track"]> }) {
  return (
    <div className="flex flex-col items-center gap-2">
      <div
        data-export-part="disc"
        className="vinyl-spin relative h-36 w-36 rounded-full shadow-lg outline-1 outline-white/10"
        style={{
          animationPlayState: playing ? "running" : "paused",
          background:
            "repeating-radial-gradient(circle at 50% 50%, #111 0 2px, #1d1d1d 2px 4px), #111",
        }}
      >
        <div
          className="absolute inset-0 rounded-full"
          style={{
            background:
              "conic-gradient(from 30deg, transparent 0 40deg, rgba(255,255,255,0.12) 60deg, transparent 80deg 220deg, rgba(255,255,255,0.08) 240deg, transparent 260deg)",
          }}
        />
        {/* Centred with insets (144px disc), not -50% translates: no half-pixel offsets */}
        <Art src={track.thumbnail} size="md" className="absolute inset-[44px] rounded-full outline-2 outline-black" />
        <span className="absolute inset-[68px] rounded-full bg-neutral-200" />
      </div>
      <div className="glass-strong max-w-[257px] rounded-full px-3.5 py-1.5 text-center text-white shadow-lg">
        <p className="truncate text-[12px] font-bold leading-tight">{track.title}</p>
        <p className="truncate text-[10px] leading-tight text-white/80">{track.artist}</p>
      </div>
    </div>
  );
}

/** Big square cover + bold white title card */
function AlbumCard({ track, playing, elapsed, snippetSec }: Props & { track: NonNullable<Props["track"]> }) {
  return (
    <div className="w-[205px] overflow-hidden rounded-2xl bg-white text-black shadow-lg">
      <Art src={track.thumbnail} size="lg" className="aspect-square w-full" />
      <div className="px-3 pb-3 pt-2">
        <div className="flex items-center gap-2">
          <p className="min-w-0 flex-1 truncate text-[15px] font-black leading-tight">{track.title}</p>
          <span className={playing ? "" : "opacity-40"}>
            <Music2 size={14} />
          </span>
        </div>
        <p className="truncate text-[12px] font-medium text-black/60">{track.artist}</p>
        <Progress elapsed={elapsed} snippetSec={snippetSec} dark />
      </div>
    </div>
  );
}

/** Compact frosted-glass bar */
function Pill({ track, playing }: Props & { track: NonNullable<Props["track"]> }) {
  return (
    <div className="glass-strong flex max-w-[264px] items-center gap-2 rounded-full py-1.5 pl-1.5 pr-3.5 text-white shadow-md">
      <Art src={track.thumbnail} size="sm" className="h-7 w-7 shrink-0 rounded-full" />
      <p className="min-w-0 truncate text-[12px] font-semibold">
        {track.title}
        <span className="font-normal text-white/75"> · {track.artist}</span>
      </p>
      <div className="scale-75">
        <Equalizer playing={playing} />
      </div>
    </div>
  );
}

/** data-export-part marks what moves: a saved video redraws those parts itself (lib/exportScene.ts) */
export default function MusicSticker(props: Props) {
  const { track, variant = "pill" } = props;
  if (variant === "none") return null;

  if (!track) {
    return (
      <div className="glass-strong flex w-[284px] items-center gap-3 rounded-2xl p-3 text-white shadow-md">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/20">
          <Music2 size={20} />
        </div>
        <div className="text-sm font-semibold">Pick a song…</div>
      </div>
    );
  }

  if (variant === "vinyl") return <Vinyl {...props} track={track} />;
  if (variant === "album") return <AlbumCard {...props} track={track} />;
  return <Pill {...props} track={track} />;
}
