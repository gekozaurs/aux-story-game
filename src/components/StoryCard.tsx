"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import {
  Heart,
  MoreHorizontal,
  Pause,
  Play,
  Send,
  User,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import MusicSticker from "./MusicSticker";

interface Props {
  imageUrl: string | null;
  track: { title: string; artist: string; thumbnail: string } | null;
  label: string;
  sublabel?: string;
  segments: number;
  activeIndex: number;
  elapsed: number;
  snippetSec: number;
  playing: boolean;
  muted: boolean;
  showTap: boolean;
  error?: string | null;
  onTogglePlay: () => void;
  onToggleMute: () => void;
  onTap: () => void;
}

/** A realistic 9:16 Instagram Story frame. Purely presentational. */
export default function StoryCard({
  imageUrl,
  track,
  label,
  sublabel = "Just now",
  segments,
  activeIndex,
  elapsed,
  snippetSec,
  playing,
  muted,
  showTap,
  error,
  onTogglePlay,
  onToggleMute,
  onTap,
}: Props) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const failed = failedUrl === imageUrl;
  const progress = snippetSec > 0 ? elapsed / snippetSec : 0;

  return (
    <div className="relative mx-auto aspect-[9/16] h-[min(58vh,520px)] max-w-full select-none overflow-hidden rounded-[28px] bg-neutral-900 shadow-2xl ring-1 ring-white/10 md:h-[min(76vh,680px)]">
      {imageUrl && !failed ? (
        <motion.img
          key={imageUrl}
          src={imageUrl}
          alt=""
          initial={{ opacity: 0, scale: 1.05 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.5 }}
          onError={() => setFailedUrl(imageUrl)}
          className="absolute inset-0 h-full w-full object-cover"
          draggable={false}
        />
      ) : (
        <div className="ig-gradient absolute inset-0 opacity-40" />
      )}

      <div className="fade-top pointer-events-none absolute inset-x-0 top-0 h-32" />
      <div className="fade-bottom pointer-events-none absolute inset-x-0 bottom-0 h-32" />

      {/* Segmented progress bar */}
      <div className="absolute inset-x-3 top-3 z-10 flex gap-1">
        {Array.from({ length: segments }).map((_, i) => (
          <div key={i} className="h-[3px] flex-1 overflow-hidden rounded-full bg-white/30">
            <div
              className="h-full rounded-full bg-white"
              style={{
                width:
                  i < activeIndex
                    ? "100%"
                    : i === activeIndex
                    ? `${Math.min(1, progress) * 100}%`
                    : "0%",
              }}
            />
          </div>
        ))}
      </div>

      {/* IG header */}
      <div className="absolute inset-x-3 top-7 z-10 flex items-center justify-between text-white">
        <div className="flex min-w-0 items-center gap-2">
          <div className="ig-gradient rounded-full p-[2px]">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-neutral-900">
              <User size={16} />
            </div>
          </div>
          <p className="truncate text-[13px] font-semibold drop-shadow">
            {label}
            <span className="font-normal text-white/70"> • {sublabel}</span>
          </p>
        </div>
        <div className="flex shrink-0 items-center">
          <button
            onClick={onTogglePlay}
            aria-label={playing ? "Pause" : "Play"}
            className="rounded-full p-1.5 transition hover:bg-white/10"
          >
            {playing ? <Pause size={18} /> : <Play size={18} />}
          </button>
          <button
            onClick={onToggleMute}
            aria-label={muted ? "Unmute" : "Mute"}
            className="rounded-full p-1.5 transition hover:bg-white/10"
          >
            {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
          </button>
          <MoreHorizontal size={18} className="mx-1 opacity-80" />
          <X size={20} className="opacity-80" />
        </div>
      </div>

      {/* Floating music sticker */}
      <div className="absolute inset-x-0 top-[56%] z-10 flex justify-center">
        <motion.div
          animate={{ y: [0, -5, 0], rotate: [-2, -1, -2] }}
          transition={{ duration: 4, repeat: Infinity, ease: "easeInOut" }}
          className="flex w-full justify-center"
        >
          <MusicSticker
            track={track}
            playing={playing}
            elapsed={elapsed}
            snippetSec={snippetSec}
          />
        </motion.div>
      </div>

      {/* Fake IG reply bar */}
      <div className="absolute inset-x-3 bottom-3 z-10 flex items-center gap-3 text-white">
        <div className="flex-1 rounded-full border border-white/50 px-4 py-2 text-sm text-white/80">
          Send message
        </div>
        <Heart size={22} />
        <Send size={22} />
      </div>

      {/* Autoplay-safe "Tap to Play" overlay */}
      {showTap && (
        <button
          onClick={onTap}
          className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-black/40 text-white backdrop-blur-sm"
        >
          <span className="ig-gradient flex h-16 w-16 items-center justify-center rounded-full shadow-xl">
            <Play size={28} fill="white" />
          </span>
          <span className="text-sm font-semibold tracking-wide">Tap to Play</span>
        </button>
      )}

      {error && (
        <div className="absolute inset-x-6 top-24 z-20 rounded-xl bg-red-500/80 px-3 py-2 text-center text-xs font-medium text-white">
          {error}
        </div>
      )}
    </div>
  );
}