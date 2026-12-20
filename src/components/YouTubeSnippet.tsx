/* eslint-disable @typescript-eslint/no-explicit-any */
"use client";

import { memo, useEffect, useRef, useState } from "react";

declare global {
  interface Window {
    YT?: any;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let apiPromise: Promise<void> | null = null;
function loadYT(): Promise<void> {
  if (typeof window === "undefined") return new Promise<void>(() => {});
  if (window.YT?.Player) return Promise.resolve();
  if (apiPromise) return apiPromise;
  apiPromise = new Promise<void>((resolve) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      resolve();
    };
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    s.async = true;
    document.head.appendChild(s);
  });
  return apiPromise;
}

interface Props {
  videoId: string | null;
  startSec: number;
  snippetSec: number;
  playing: boolean;
  muted: boolean;
  /** 0..100 */
  volume: number;
  /** Change this number to jump back to the start of the snippet */
  restartToken?: number;
  onElapsed?: (sec: number) => void;
  /** Browser refused to autoplay: parent should show "Tap to Play" */
  onBlocked?: () => void;
  onError?: () => void;
  /** True only while YouTube reports it is actually playing (not buffering,
   *  cued, paused or blocked). Drives the sticker's spin / equalizer. */
  onAudible?: (on: boolean) => void;
}

/**
 * Invisible YouTube player that plays [startSec, startSec + snippetSec] on loop.
 * Audio only: the photo is shown by StoryCard.
 */
function YouTubeSnippet({
  videoId,
  startSec,
  snippetSec,
  playing,
  muted,
  volume,
  restartToken = 0,
  onElapsed,
  onBlocked,
  onError,
  onAudible,
}: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<any>(null);
  const loadedKey = useRef("");
  const [ready, setReady] = useState(false);
  const latest = useRef({ startSec, snippetSec, onElapsed, onBlocked, onError, onAudible });
  const key = videoId ? `${videoId}:${startSec}` : "";

  useEffect(() => {
    latest.current = { startSec, snippetSec, onElapsed, onBlocked, onError, onAudible };
  });

  // Create the player once
  useEffect(() => {
    let cancelled = false;
    loadYT().then(() => {
      if (cancelled || !hostRef.current || !window.YT?.Player) return;
      const el = document.createElement("div");
      hostRef.current.appendChild(el);
      playerRef.current = new window.YT.Player(el, {
        width: "200",
        height: "200",
        playerVars: {
          controls: 0,
          playsinline: 1,
          rel: 0,
          modestbranding: 1,
          disablekb: 1,
          fs: 0,
          iv_load_policy: 3,
        },
        events: {
          onReady: () => {
            if (!cancelled) setReady(true);
          },
          onStateChange: (e: any) => {
            latest.current.onAudible?.(e.data === 1); // 1 = PLAYING
            if (e.data === 0) {
              // Video ended before the snippet did: loop
              playerRef.current?.seekTo(latest.current.startSec, true);
              playerRef.current?.playVideo();
            }
          },
          onError: () => latest.current.onError?.(),
        },
      });
    });
    const host = hostRef.current;
    return () => {
      cancelled = true;
      latest.current.onAudible?.(false);
      try {
        // destroy() also removes the iframe and its YouTube event listeners
        playerRef.current?.destroy();
      } catch {
        /* ignore */
      }
      host?.replaceChildren(); // drop any leftover placeholder node
      playerRef.current = null;
      loadedKey.current = "";
      setReady(false);
    };
  }, []);

  // Play / pause / load / mute
  useEffect(() => {
    const p = playerRef.current;
    if (!ready || !p) return;
    try {
      if (!videoId) {
        p.pauseVideo?.();
        return;
      }

      if (playing) {
        if (loadedKey.current !== key) {
          p.loadVideoById({ videoId, startSeconds: startSec });
          loadedKey.current = key;
        } else {
          p.playVideo();
        }
        const t = setTimeout(() => {
          const s = p.getPlayerState?.();
          if (s !== 1 && s !== 3) latest.current.onBlocked?.();
        }, 2500);
        return () => clearTimeout(t);
      }

      p.pauseVideo?.();
      if (loadedKey.current !== key) {
        p.cueVideoById({ videoId, startSeconds: startSec });
        loadedKey.current = key;
      }
    } catch {
      /* player not ready yet */
    }
  }, [ready, playing, key, videoId, startSec]);

  // Volume / mute on their own, so dragging the slider never restarts playback
  useEffect(() => {
    const p = playerRef.current;
    if (!ready || !p) return;
    try {
      p.setVolume?.(volume);
      if (muted || volume === 0) p.mute();
      else p.unMute();
    } catch {
      /* player not ready yet */
    }
  }, [ready, muted, volume, key]);

  // Replay button: seek back to the snippet start
  const lastRestart = useRef(restartToken);
  useEffect(() => {
    if (lastRestart.current === restartToken) return;
    lastRestart.current = restartToken;
    const p = playerRef.current;
    if (!ready || !p || loadedKey.current !== key) return; // not loaded yet: it starts at startSec anyway
    try {
      p.seekTo(latest.current.startSec, true);
      p.playVideo();
      latest.current.onElapsed?.(0);
    } catch {
      /* ignore */
    }
  }, [restartToken, ready, key]);

  // Report progress and enforce the snippet length (loops back to the start)
  useEffect(() => {
    if (!ready || !playing || !videoId) return;
    const id = setInterval(() => {
      const p = playerRef.current;
      if (!p || loadedKey.current !== key) return;
      try {
        if (p.getPlayerState?.() !== 1) return;
        const el = p.getCurrentTime() - startSec;
        if (el >= snippetSec) {
          p.seekTo(startSec, true);
          latest.current.onElapsed?.(0);
          return;
        }
        latest.current.onElapsed?.(Math.max(0, el));
      } catch {
        /* ignore */
      }
    }, 250);
    return () => clearInterval(id);
  }, [ready, playing, videoId, key, startSec, snippetSec]);

  return (
    <div
      ref={hostRef}
      aria-hidden
      className="pointer-events-none fixed bottom-0 right-0 h-[2px] w-[2px] overflow-hidden opacity-[0.01]"
    />
  );
}

export default memo(YouTubeSnippet);
