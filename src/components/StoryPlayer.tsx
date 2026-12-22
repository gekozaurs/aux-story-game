"use client";

import { memo, useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Volume2 } from "lucide-react";
import StoryCard, { type StoryEditor } from "./StoryCard";
import YouTubeSnippet, { type SnippetHandle } from "./YouTubeSnippet";
import PreviewSnippet from "./PreviewSnippet";
import VolumeControl, { useSideRail } from "./VolumeControl";
import SaveStoryButton from "./SaveStoryButton";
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
  /**
   * Extra controls for the story's rail (e.g. the emoji reactions). The rail
   * sits beside the card on wide screens (always in view, even on short
   * monitors) and stacks under it on phones / portrait tablets.
   */
  rail?: React.ReactNode;
  /** Room code: adds buttons that download the story as a video or a PNG */
  saveCode?: string;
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
  rail,
  saveCode,
}: Props) {
  const cardRef = useRef<HTMLDivElement>(null);
  const side = useSideRail();
  const isPreview = track?.source === "preview";
  /** Picked, still resolving, but the catalog has a 30s preview: play it meanwhile */
  const interimUrl = track && !isPreview && !track.videoId && track.previewUrl ? track.previewUrl : null;
  const audioId = track ? (isPreview ? track.previewUrl ?? "" : track.videoId || interimUrl || "") : "";
  const trackKey = track ? `${isPreview ? "p" : interimUrl ? "i" : "y"}:${audioId}:${interimUrl ? 0 : startSec}` : "";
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
  /** What each player is really doing (vs. `playing` = what we asked for) */
  const [ytAudible, setYtAudible] = useState(false);
  const [pvAudible, setPvAudible] = useState(false);
  /**
   * Resolve landed while the interim preview was audible: keep the preview
   * going until YouTube really makes sound (no gap on iPad, where YouTube may
   * still need one tap). Holds the preview URL being bridged.
   */
  const [bridge, setBridge] = useState<string | null>(null);
  const [prevInterim, setPrevInterim] = useState<{ url: string | null; audible: boolean }>({
    url: interimUrl,
    audible: false,
  });
  if (prevInterim.url !== interimUrl || (interimUrl && prevInterim.audible !== pvAudible)) {
    setPrevInterim({ url: interimUrl, audible: Boolean(interimUrl) && pvAudible });
  }

  // New story, track or start time: reset (and autoplay if allowed / asked for)
  if (prevKey !== key) {
    setPrevKey(key);
    setPrevTrackKey(trackKey);
    setElapsed(0);
    setError(null);
    setUserPaused(false);
    setBlocked(false);
    // The resolve swapped the interim preview for the full song: bridge it
    const bridging =
      Boolean(track?.videoId) && !isPreview && prevInterim.audible && prevInterim.url === (track?.previewUrl ?? null);
    setBridge(bridging ? prevInterim.url : null);
    setPlaying(Boolean(track) && (isAudioUnlocked() || autoPlay || bridging));
    setYtAudible(false);
    if (!bridging) setPvAudible(false);
    // Same song as the previous story: the player won't reload, so seek back
    if (track && prevTrackKey === trackKey) setRestart((n) => n + 1);
  }

  /** Which element carries the track itself (the bridge is only a stand-in) */
  const onPreviewEl = isPreview || Boolean(interimUrl);
  const audible = onPreviewEl ? pvAudible : ytAudible || Boolean(bridge && pvAudible);
  // The sticker spins / bounces only while sound is really coming out
  const stickerLive = (playing || Boolean(bridge)) && audible && !muted && volume > 0;

  // A picked song can be waiting on /api/music/resolve: nothing to play yet
  const hasTrack = Boolean(track) && Boolean(audioId);
  // While the bridge is audible, the rail's "Tap for the full song" asks instead
  const showTap = hasTrack && !playing && !userPaused && !error && !bridge;

  // Both players stay mounted (the YouTube iframe is slow to rebuild); only
  // the one matching the track's source gets a source and is kicked.
  const ytSnippet = useRef<SnippetHandle>(null);
  const previewSnippet = useRef<SnippetHandle>(null);
  const previewRef = useRef(onPreviewEl);
  useEffect(() => {
    previewRef.current = onPreviewEl;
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
  const want = useRef({ hasTrack, playing, blocked, userPaused, error, onPreviewEl });
  useEffect(() => {
    want.current = { hasTrack, playing, blocked, userPaused, error, onPreviewEl };
  });

  /** Sound really started on the element that carries the track */
  const started = useCallback(() => {
    setBlocked(false);
    // Sound started from a page-wide tap (see below): catch the UI up, unless
    // the person has paused in the meantime
    if (!want.current.userPaused) setPlaying(true);
  }, []);
  const onYtAudible = useCallback(
    (on: boolean) => {
      setYtAudible(on);
      if (!on) return;
      setBridge(null); // the full song is playing: drop the stand-in
      started();
    },
    [started]
  );
  const onPvAudible = useCallback(
    (on: boolean) => {
      setPvAudible(on);
      if (on && want.current.onPreviewEl) started();
    },
    [started]
  );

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
      exportRef={cardRef}
    />
  );

  return (
    <>
      <div className="flex w-full flex-col items-center lg:flex-row lg:items-start lg:justify-center lg:gap-4">
        {/* Editing gets a gentler tilt; it flattens the instant a gesture starts */}
        <TiltCard max={editor ? 3 : 5} className="mx-auto w-fit lg:mx-0">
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

        {/* Rail: beside the card (lg+, sticky so it never scrolls away), under it otherwise */}
        <div
          className="mt-2.5 flex w-full flex-col items-center gap-2.5 lg:sticky lg:top-[4.75rem] lg:mt-1 lg:w-auto lg:gap-3"
          aria-label="Story controls"
          role="group"
        >
          {/* Space is always reserved so picking a song doesn't shift the layout.
              If the browser blocked the sound, a big one-tap button takes the
              volume control's place; its onClick starts the player synchronously. */}
          <div
            className={`flex min-h-11 w-full items-center justify-center gap-2.5 lg:w-auto lg:flex-col lg:gap-3 ${track ? "" : "invisible"}`}
            aria-hidden={!track}
          >
            {blocked && track && !error ? (
              <button
                type="button"
                onClick={tap}
                data-nopress
                data-audio-tap
                className={`btn-primary tap-sound ${side ? "tap-sound-rail" : ""}`}
              >
                <Volume2 size={22} strokeWidth={2.6} aria-hidden />
                {bridge ? "Tap for the full song" : "Tap for sound"}
              </button>
            ) : (
              <VolumeControl orientation={side ? "vertical" : "horizontal"} />
            )}
            {saveCode && track && (
              <SaveStoryButton
                key={transitionKey}
                cardRef={cardRef}
                roomCode={saveCode}
                track={track}
                startSec={startSec}
                snippetSec={snippetSec}
              />
            )}
          </div>
          {rail}
        </div>
      </div>
      <YouTubeSnippet
        ref={ytSnippet}
        videoId={track && !isPreview ? track.videoId || null : null}
        altVideoIds={track?.alts}
        startSec={startSec}
        snippetSec={snippetSec}
        playing={playing && !onPreviewEl}
        muted={muted}
        volume={volume}
        restartToken={restart}
        onElapsed={setElapsed}
        onBlocked={onBlocked}
        onError={onError}
        onAudible={onYtAudible}
      />
      {/* The 30s preview: the track itself (source "preview"), the stand-in
          while a pick resolves (from 0: it's its own clip), or the bridge
          until YouTube is audible (keeps going even if YouTube is blocked) */}
      <PreviewSnippet
        ref={previewSnippet}
        url={isPreview ? track?.previewUrl ?? null : interimUrl ?? bridge}
        startSec={isPreview ? startSec : 0}
        snippetSec={snippetSec}
        playing={onPreviewEl ? playing : Boolean(bridge) && !userPaused}
        muted={muted}
        volume={volume}
        restartToken={restart}
        onElapsed={bridge ? undefined : setElapsed}
        onBlocked={bridge ? undefined : onBlocked}
        onError={bridge ? undefined : onError}
        onAudible={onPvAudible}
      />
    </>
  );
}

export default memo(StoryPlayer);
