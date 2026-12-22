/* eslint-disable @typescript-eslint/no-explicit-any */
"use client";

import { memo, useEffect, useImperativeHandle, useRef, useState } from "react";
import { getVolume, isCoarsePointer } from "@/lib/volume";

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

/** Imperative handle: call from inside a click/tap handler (synchronously) */
export interface SnippetHandle {
  /**
   * Unmute + start playback right now. iOS only lets a YouTube iframe make
   * sound when playVideo() runs inside the user's gesture, so this must be
   * called directly from the handler, never from an effect.
   * Returns false if the player isn't ready yet.
   */
  kick: () => boolean;
}

/** How long after asking to play before "not playing" counts as blocked */
const BLOCKED_MS = 1500;
/** Still not playing this long after asking: treat as stuck and offer the tap */
const STUCK_MS = 5000;
/** YouTube error codes that mean "this video won't play here" (removed,
 *  private, or embedding disabled): worth trying a backup id */
const UNPLAYABLE_CODES = new Set([100, 101, 150]);

interface Props {
  ref?: React.Ref<SnippetHandle>;
  videoId: string | null;
  /** Backup ids, tried in order when videoId can't be embedded */
  altVideoIds?: string[];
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
  /** Nothing left to try: not the video, nor any of the backups */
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
  ref,
  videoId: baseId,
  altVideoIds,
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
  // Which of [baseId, ...altVideoIds] is playing; back to the first on a new song
  const [alt, setAlt] = useState({ base: "", i: 0 });
  const ids = baseId ? [baseId, ...(altVideoIds ?? []).filter((id) => id && id !== baseId)] : [];
  const altIndex = baseId && alt.base === baseId ? Math.min(alt.i, ids.length - 1) : 0;
  const videoId = ids[altIndex] ?? null;
  const key = videoId ? `${videoId}:${startSec}` : "";
  const latest = useRef({
    videoId,
    key,
    muted,
    volume,
    startSec,
    snippetSec,
    onElapsed,
    onBlocked,
    onError,
    onAudible,
    baseId,
    altIndex,
    idCount: ids.length,
  });

  useEffect(() => {
    latest.current = {
      videoId,
      key,
      muted,
      volume,
      startSec,
      snippetSec,
      onElapsed,
      onBlocked,
      onError,
      onAudible,
      baseId,
      altIndex,
      idCount: ids.length,
    };
  });

  // Synchronous play for gesture handlers (see SnippetHandle.kick)
  useImperativeHandle(
    ref,
    () => ({
      kick: () => {
        const p = playerRef.current;
        const { videoId: id, key: k, startSec: s } = latest.current;
        // Read the store, not the last-rendered prop: a "sound on" tap updates it
        // synchronously right before calling kick()
        const { muted: m, volume: v } = getVolume();
        if (!p || !id || typeof p.playVideo !== "function") return false;
        try {
          if (!m) {
            p.setVolume?.(isCoarsePointer() ? 100 : Math.max(1, v));
            p.unMute?.();
          }
          if (loadedKey.current !== k) {
            p.loadVideoById({ videoId: id, startSeconds: s });
            loadedKey.current = k;
          } else {
            p.playVideo();
          }
          return true;
        } catch {
          return false;
        }
      },
    }),
    []
  );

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
          // Inline on iOS (never jumps into the fullscreen player), JS API on,
          // and pinned to this origin so postMessage commands are accepted
          playsinline: 1,
          enablejsapi: 1,
          origin: window.location.origin,
          rel: 0,
          modestbranding: 1,
          disablekb: 1,
          fs: 0,
          iv_load_policy: 3,
        },
        events: {
          onReady: (e: any) => {
            try {
              // Belt and braces: autoplay delegation + inline playback on the iframe
              const f: HTMLIFrameElement | undefined = e?.target?.getIframe?.();
              if (f) {
                const allow = f.getAttribute("allow") ?? "";
                if (!/\bautoplay\b/.test(allow)) f.setAttribute("allow", `autoplay; encrypted-media; ${allow}`.trim());
                f.setAttribute("playsinline", "");
                f.setAttribute("webkit-playsinline", "");
              }
            } catch {
              /* ignore */
            }
            if (!cancelled) setReady(true);
          },
          // The browser refused to start playback (no gesture yet)
          onAutoplayBlocked: () => latest.current.onBlocked?.(),
          onStateChange: (e: any) => {
            latest.current.onAudible?.(e.data === 1); // 1 = PLAYING
            if (e.data === 1 && !latest.current.muted) {
              // Never leave the iframe muted by accident (e.g. a muted-autoplay fallback)
              try {
                if (playerRef.current?.isMuted?.()) playerRef.current.unMute();
              } catch {
                /* ignore */
              }
            }
            if (e.data === 0) {
              // Video ended before the snippet did: loop
              playerRef.current?.seekTo(latest.current.startSec, true);
              playerRef.current?.playVideo();
            }
          },
          onError: (e: any) => {
            const { baseId: b, altIndex: i, idCount } = latest.current;
            if (b && UNPLAYABLE_CODES.has(Number(e?.data)) && i + 1 < idCount) {
              setAlt({ base: b, i: i + 1 }); // the play effect loads the backup
              return;
            }
            latest.current.onError?.();
          },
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
        // Phones block un-gestured playback silently: if it isn't playing (or
        // at least buffering) soon, the parent shows the one-tap sound button.
        const t1 = setTimeout(() => {
          const s = p.getPlayerState?.();
          if (s !== 1 && s !== 3) latest.current.onBlocked?.();
        }, BLOCKED_MS);
        const t2 = setTimeout(() => {
          if (p.getPlayerState?.() !== 1) latest.current.onBlocked?.();
        }, STUCK_MS);
        return () => {
          clearTimeout(t1);
          clearTimeout(t2);
        };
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

  // Volume / mute on their own, so dragging the slider never restarts playback.
  // Phones: hardware buttons own the volume (iOS ignores setVolume anyway), so
  // the player stays at full level and only an explicit mute silences it.
  useEffect(() => {
    const p = playerRef.current;
    if (!ready || !p) return;
    try {
      const coarse = isCoarsePointer();
      p.setVolume?.(coarse ? 100 : volume);
      if (muted || (!coarse && volume === 0)) p.mute();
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
