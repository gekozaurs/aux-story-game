"use client";

import { useState } from "react";
import StoryCard from "./StoryCard";
import YouTubeSnippet from "./YouTubeSnippet";
import type { StickerPreset } from "@/types/game";

// Once the person has tapped anywhere on the page, later tracks can auto-play
let unlocked = false;
if (typeof window !== "undefined") {
  window.addEventListener(
    "pointerdown",
    () => {
      unlocked = true;
    },
    { passive: true, capture: true }
  );
}

export interface PlayerTrack {
  videoId: string;
  title: string;
  artist: string;
  thumbnail: string;
}

interface Props {
  imageUrl: string | null;
  track: PlayerTrack | null;
  startSec: number;
  snippetSec: number;
  label: string;
  sublabel?: string;
  segments?: number;
  activeIndex?: number;
  sticker?: StickerPreset;
  /** Drawn over the photo, e.g. floating reactions */
  overlay?: React.ReactNode;
}

/** StoryCard + the hidden YouTube player, wired together */
export default function StoryPlayer({
  imageUrl,
  track,
  startSec,
  snippetSec,
  label,
  sublabel,
  segments = 1,
  activeIndex = 0,
  sticker = "pill",
  overlay,
}: Props) {
  const key = track ? `${track.videoId}:${startSec}` : "";
  const [prevKey, setPrevKey] = useState(key);
  const [playing, setPlaying] = useState(false);
  const [userPaused, setUserPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [restart, setRestart] = useState(0);

  // New track or new start time: reset (and autoplay if the browser allows it)
  if (prevKey !== key) {
    setPrevKey(key);
    setElapsed(0);
    setError(null);
    setUserPaused(false);
    setPlaying(Boolean(track) && unlocked);
  }

  const showTap = Boolean(track) && !playing && !userPaused && !error;

  const tap = () => {
    unlocked = true;
    setUserPaused(false);
    setPlaying(true);
  };

  /** Jump back to the start of the snippet and play */
  const replay = () => {
    if (!track) return;
    unlocked = true;
    setElapsed(0);
    setUserPaused(false);
    setPlaying(true);
    setRestart((n) => n + 1);
  };

  const togglePlay = () => {
    if (!track) return;
    if (playing) {
      setPlaying(false);
      setUserPaused(true);
    } else {
      tap();
    }
  };

  return (
    <>
      <StoryCard
        imageUrl={imageUrl}
        track={track}
        label={label}
        sublabel={sublabel}
        segments={segments}
        activeIndex={activeIndex}
        elapsed={elapsed}
        snippetSec={snippetSec}
        playing={playing}
        muted={muted}
        showTap={showTap}
        error={error}
        onTogglePlay={togglePlay}
        onToggleMute={() => setMuted((m) => !m)}
        onTap={tap}
        onReplay={replay}
        sticker={sticker}
        overlay={overlay}
      />
      <YouTubeSnippet
        videoId={track?.videoId ?? null}
        startSec={startSec}
        snippetSec={snippetSec}
        playing={playing}
        muted={muted}
        restartToken={restart}
        onElapsed={setElapsed}
        onBlocked={() => setPlaying(false)}
        onError={() => {
          setPlaying(false);
          setError("This track can't be played here. Try another one!");
        }}
      />
    </>
  );
}