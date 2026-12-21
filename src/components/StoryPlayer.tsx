"use client";

import { memo, useCallback, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import StoryCard, { type StoryEditor } from "./StoryCard";
import YouTubeSnippet from "./YouTubeSnippet";
import VolumeControl from "./VolumeControl";
import TiltCard from "./game/TiltCard";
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
  /**
   * Try to play as soon as the component mounts and every time the track
   * changes, even if the page was never tapped. If the browser blocks it, a
   * themed one-tap "Play" fallback appears over the card.
   * Default false: only plays on its own once the page has been tapped.
   */
  autoPlay?: boolean;
  /**
   * Identity of the story being shown (e.g. the submission id). When set, a
   * change swaps the card with a slide/tilt transition and restarts playback,
   * even if two stories share the same track. Leave unset where the card is
   * edited in place (Submission screen).
   */
  transitionKey?: string;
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
  autoPlay = false,
  transitionKey,
}: Props) {
  const trackKey = track ? `${track.videoId}:${startSec}` : "";
  const key = `${transitionKey ?? ""}|${trackKey}`;
  const [prevKey, setPrevKey] = useState(key);
  const [prevTrackKey, setPrevTrackKey] = useState(trackKey);
  const [playing, setPlaying] = useState(() => autoPlay && Boolean(track));
  const [userPaused, setUserPaused] = useState(false);
  /** The browser refused to start playback without a gesture */
  const [blocked, setBlocked] = useState(false);
  const { volume, muted } = useVolume();
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [restart, setRestart] = useState(0);
  /** What the YouTube player is really doing (vs. `playing` = what we asked for) */
  const [audible, setAudible] = useState(false);

  // New story, track or start time: reset (and autoplay if allowed / asked for)
  if (prevKey !== key) {
    setPrevKey(key);
    setPrevTrackKey(trackKey);
    setElapsed(0);
    setError(null);
    setUserPaused(false);
    setBlocked(false);
    setPlaying(Boolean(track) && (unlocked || autoPlay));
    setAudible(false);
    // Same song as the previous story: the player won't reload, so seek back
    if (track && prevTrackKey === trackKey) setRestart((n) => n + 1);
  }

  // The sticker spins / bounces only while sound is really coming out
  const stickerLive = playing && audible && !muted && volume > 0;

  const showTap = Boolean(track) && !playing && !userPaused && !error;
  const hasTrack = Boolean(track);

  const tap = useCallback(() => {
    unlocked = true;
    setUserPaused(false);
    setBlocked(false);
    setPlaying(true);
  }, []);

  /** Jump back to the start of the snippet and play */
  const replay = useCallback(() => {
    if (!hasTrack) return;
    unlocked = true;
    setElapsed(0);
    setUserPaused(false);
    setBlocked(false);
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

  const onBlocked = useCallback(() => {
    setPlaying(false);
    setBlocked(true);
  }, []);
  const onError = useCallback(() => {
    setPlaying(false);
    setError("This track can't be played here. Try another one!");
  }, []);
  const onAudible = useCallback((on: boolean) => {
    setAudible(on);
    if (on) setBlocked(false);
  }, []);

  const card = (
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
      blocked={blocked}
      error={error}
      onTogglePlay={togglePlay}
      onTap={tap}
      onReplay={replay}
      look={look}
      editor={editor}
      overlay={overlay}
    />
  );

  return (
    <>
      {/* Editing gets a gentler tilt; it flattens the instant a gesture starts */}
      <TiltCard max={editor ? 3 : 5} className="mx-auto w-fit max-w-full">
        {transitionKey === undefined ? (
          card
        ) : (
          // Story swap: the old card slides/tilts out while the new one deals in
          // (transform + opacity only). One YouTube player is kept throughout.
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.div
              key={transitionKey}
              initial={{ opacity: 0, x: 70, rotate: 5, scale: 0.94 }}
              animate={{ opacity: 1, x: 0, rotate: 0, scale: 1 }}
              exit={{ opacity: 0, x: -70, rotate: -5, scale: 0.94 }}
              transition={{ type: "spring", bounce: 0.22, duration: 0.55 }}
            >
              {card}
            </motion.div>
          </AnimatePresence>
        )}
      </TiltCard>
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
        onAudible={onAudible}
      />
    </>
  );
}

export default memo(StoryPlayer);
