"use client";

import { memo, useCallback, useState } from "react";
import StoryCard, { type StoryEditor } from "./StoryCard";
import YouTubeSnippet from "./YouTubeSnippet";
import VolumeControl from "./VolumeControl";
import { useVolume } from "@/lib/volume";
import type { StoryLook } from "@/types/game";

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
  /** Sticker preset/position/size and photo filter */
  look?: StoryLook;
  /** Submission screen only: drag the sticker, swipe for filters */
  editor?: StoryEditor;
  /** Drawn over the photo, e.g. floating reactions */
  overlay?: React.ReactNode;
}

/** StoryCard + the hidden YouTube player, wired together */
function StoryPlayer({
  imageUrl,
  track,
  startSec,
  snippetSec,
  label,
  sublabel,
  segments = 1,
  activeIndex = 0,
  look,
  editor,
  overlay,
}: Props) {
  const key = track ? `${track.videoId}:${startSec}` : "";
  const [prevKey, setPrevKey] = useState(key);
  const [playing, setPlaying] = useState(false);
  const [userPaused, setUserPaused] = useState(false);
  const { volume, muted } = useVolume();
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [restart, setRestart] = useState(0);
  /** What the YouTube player is really doing (vs. `playing` = what we asked for) */
  const [audible, setAudible] = useState(false);

  // New track or new start time: reset (and autoplay if the browser allows it)
  if (prevKey !== key) {
    setPrevKey(key);
    setElapsed(0);
    setError(null);
    setUserPaused(false);
    setPlaying(Boolean(track) && unlocked);
    setAudible(false);
  }

  // The sticker spins / bounces only while sound is really coming out
  const stickerLive = playing && audible && !muted && volume > 0;

  const showTap = Boolean(track) && !playing && !userPaused && !error;
  const hasTrack = Boolean(track);

  const tap = useCallback(() => {
    unlocked = true;
    setUserPaused(false);
    setPlaying(true);
  }, []);

  /** Jump back to the start of the snippet and play */
  const replay = useCallback(() => {
    if (!hasTrack) return;
    unlocked = true;
    setElapsed(0);
    setUserPaused(false);
    setPlaying(true);
    setRestart((n) => n + 1);
  }, [hasTrack]);

  const togglePlay = useCallback(() => {
    if (!hasTrack) return;
    if (playing) {
      setPlaying(false);
      setUserPaused(true);
    } else {
      tap();
    }
  }, [hasTrack, playing, tap]);

  const onBlocked = useCallback(() => setPlaying(false), []);
  const onError = useCallback(() => {
    setPlaying(false);
    setError("This track can't be played here. Try another one!");
  }, []);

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
        stickerLive={stickerLive}
        showTap={showTap}
        error={error}
        onTogglePlay={togglePlay}
        onTap={tap}
        onReplay={replay}
        look={look}
        editor={editor}
        overlay={overlay}
      />
      {/* Space is always reserved so picking a song doesn't shift the layout */}
      <div
        className={`mt-2.5 flex w-full justify-center ${track ? "" : "invisible"}`}
        aria-hidden={!track}
      >
        <VolumeControl />
      </div>
      <YouTubeSnippet
        videoId={track?.videoId ?? null}
        startSec={startSec}
        snippetSec={snippetSec}
        playing={playing}
        muted={muted}
        volume={volume}
        restartToken={restart}
        onElapsed={setElapsed}
        onBlocked={onBlocked}
        onError={onError}
        onAudible={setAudible}
      />
    </>
  );
}

export default memo(StoryPlayer);
