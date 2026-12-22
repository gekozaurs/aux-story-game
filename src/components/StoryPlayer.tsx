"use client";

import { memo, useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Volume2 } from "lucide-react";
import StoryCard, { type StoryEditor } from "./StoryCard";
import YouTubeSnippet, { type SnippetHandle } from "./YouTubeSnippet";
import PreviewSnippet from "./PreviewSnippet";
import VolumeControl from "./VolumeControl";
import TiltCard from "./game/TiltCard";
import { useVolume } from "@/lib/volume";
import { isAudioUnlocked, markAudioUnlocked, registerAudioPlayer } from "@/hooks/useAudioUnlock";
import type { StoryLook, Submission, TrackSource } from "@/types/game";

// Once the person has tapped anywhere on the page, later tracks can auto-play.
// The global gesture listener + player registry live in useAudioUnlock.

export interface PlayerTrack {
  videoId: string;
  title: string;
  artist: string;
  thumbnail: string;
  /** Default "youtube". "preview" plays previewUrl (an iTunes 30s clip) */
  source?: TrackSource;
  previewUrl?: string | null;
  /** Backup YouTube ids, tried when videoId won't embed */
  alts?: string[];
  itunesId?: number | null;
}

/** The playable track of a locked-in submission */
export function playerTrackOf(s: Submission): PlayerTrack {
  return {
    videoId: s.video_id,
    title: s.title,
    artist: s.artist,
    thumbnail: s.thumbnail,
    source: s.source ?? "youtube",
    previewUrl: s.preview_url ?? null,
    alts: s.alt_video_ids ?? [],
    itunesId: s.itunes_id ?? null,
  };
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

/** StoryCard + the hidden audio (YouTube or 30s preview), wired together */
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
  const isPreview = track?.source === "preview";
  const audioId = track ? (isPreview ? track.previewUrl ?? "" : track.videoId) : "";
  const trackKey = track ? `${isPreview ? "p" : "y"}:${audioId}:${startSec}` : "";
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
    setPlaying(Boolean(track) && (isAudioUnlocked() || autoPlay));
    setAudible(false);
    // Same song as the previous story: the player won't reload, so seek back
    if (track && prevTrackKey === trackKey) setRestart((n) => n + 1);
  }

  // The sticker spins / bounces only while sound is really coming out
  const stickerLive = playing && audible && !muted && volume > 0;

  // A picked song can be waiting on /api/music/resolve: nothing to play yet
  const hasTrack = Boolean(track) && Boolean(audioId);
  const showTap = hasTrack && !playing && !userPaused && !error;

  // Both players stay mounted (the YouTube iframe is slow to rebuild); only
  // the one matching the track's source gets a source and is kicked.
  const ytSnippet = useRef<SnippetHandle>(null);
  const previewSnippet = useRef<SnippetHandle>(null);
  const previewRef = useRef(isPreview);
  useEffect(() => {
    previewRef.current = isPreview;
  });
  const snippet = useRef<SnippetHandle>({
    kick: () => (previewRef.current ? previewSnippet : ytSnippet).current?.kick() ?? false,
  });

  /** Every play path starts the iframe synchronously inside the tap (iOS
   *  needs that), then syncs React state. */
  const tap = useCallback(() => {
    markAudioUnlocked();
    snippet.current?.kick();
    setUserPaused(false);
    setBlocked(false);
    setPlaying(true);
  }, []);

  /** Jump back to the start of the snippet and play */
  const replay = useCallback(() => {
    if (!hasTrack) return;
    markAudioUnlocked();
    snippet.current?.kick();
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
  // Latest state for callbacks that run outside React (gesture listener, YT events)
  const want = useRef({ hasTrack, playing, blocked, userPaused, error });
  useEffect(() => {
    want.current = { hasTrack, playing, blocked, userPaused, error };
  });

  const onAudible = useCallback((on: boolean) => {
    setAudible(on);
    if (!on) return;
    setBlocked(false);
    // Sound started from a page-wide tap (see below): catch the UI up, unless
    // the person has paused in the meantime
    if (!want.current.userPaused) setPlaying(true);
  }, []);

  // Any tap anywhere on the page starts a player that is waiting for one
  // (blocked, or asked to play but not audible yet) inside that very gesture.
  useEffect(
    () =>
      registerAudioPlayer({
        wants: () => {
          const w = want.current;
          return w.hasTrack && !w.userPaused && !w.error && (w.playing || w.blocked);
        },
        // Only the iframe is touched here (this runs on pointerdown, before the
        // click): swapping UI now would move a different button under the
        // finger. React state catches up from onAudible once sound starts.
        kick: () => {
          snippet.current?.kick();
        },
      }),
    []
  );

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
      <TiltCard max={editor ? 3 : 5} className="mx-auto w-fit">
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
      {/* Space is always reserved so picking a song doesn't shift the layout.
          If the browser blocked the sound, a big one-tap button takes the
          volume pill's place; its onClick starts the player synchronously. */}
      <div
        className={`mt-2.5 flex min-h-11 w-full items-center justify-center ${track ? "" : "invisible"}`}
        aria-hidden={!track}
      >
        {blocked && track && !error ? (
          <button type="button" onClick={tap} data-nopress data-audio-tap className="btn-primary tap-sound">
            <Volume2 size={22} strokeWidth={2.6} aria-hidden />
            Tap for sound
          </button>
        ) : (
          <VolumeControl />
        )}
      </div>
      <YouTubeSnippet
        ref={ytSnippet}
        videoId={track && !isPreview ? track.videoId || null : null}
        altVideoIds={track?.alts}
        startSec={startSec}
        snippetSec={snippetSec}
        playing={playing && !isPreview}
        muted={muted}
        volume={volume}
        restartToken={restart}
        onElapsed={setElapsed}
        onBlocked={onBlocked}
        onError={onError}
        onAudible={onAudible}
      />
      <PreviewSnippet
        ref={previewSnippet}
        url={isPreview ? track?.previewUrl ?? null : null}
        startSec={startSec}
        snippetSec={snippetSec}
        playing={playing && isPreview}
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
