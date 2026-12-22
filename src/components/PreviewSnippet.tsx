"use client";

import { memo, useEffect, useImperativeHandle, useRef } from "react";
import { getVolume, isCoarsePointer } from "@/lib/volume";
import type { SnippetHandle } from "./YouTubeSnippet";

/** How long after asking to play before "still paused" counts as blocked */
const BLOCKED_MS = 1500;

interface Props {
  ref?: React.Ref<SnippetHandle>;
  /** iTunes 30s preview clip; null = idle */
  url: string | null;
  /** Offset into the clip */
  startSec: number;
  snippetSec: number;
  playing: boolean;
  muted: boolean;
  /** 0..100 */
  volume: number;
  restartToken?: number;
  onElapsed?: (sec: number) => void;
  onBlocked?: () => void;
  onError?: () => void;
  onAudible?: (on: boolean) => void;
}

/**
 * Hidden HTML5 <audio> player for iTunes 30s previews. Same contract as
 * YouTubeSnippet (kick() for the iOS gesture unlock, the same callbacks), so
 * StoryPlayer can drive either one.
 */
function PreviewSnippet({
  ref,
  url,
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
  const audioRef = useRef<HTMLAudioElement>(null);
  const key = url ? `${url}:${startSec}` : "";
  /** The key whose start position has been applied to the element */
  const seekedKey = useRef("");
  const latest = useRef({ url, key, startSec, snippetSec, onElapsed, onBlocked, onError, onAudible });
  useEffect(() => {
    latest.current = { url, key, startSec, snippetSec, onElapsed, onBlocked, onError, onAudible };
  });

  /** Where playback should start: the cut, kept inside the clip */
  const startOf = (a: HTMLAudioElement) => {
    const s = latest.current.startSec;
    return Number.isFinite(a.duration) && a.duration > 0 ? Math.min(s, Math.max(0, a.duration - 1)) : s;
  };

  /** Jump to the cut once metadata is in (seeking earlier is ignored) */
  const applySeek = (a: HTMLAudioElement) => {
    if (seekedKey.current === latest.current.key || a.readyState < 1) return;
    try {
      a.currentTime = startOf(a);
      seekedKey.current = latest.current.key;
    } catch {
      /* not seekable yet */
    }
  };

  const tryPlay = (a: HTMLAudioElement) => {
    a.play().catch((e: unknown) => {
      const name = (e as { name?: string })?.name;
      if (name === "NotAllowedError") latest.current.onBlocked?.();
      // AbortError: the source changed mid-start, the next effect retries
    });
  };

  useImperativeHandle(
    ref,
    () => ({
      kick: () => {
        const a = audioRef.current;
        if (!a || !latest.current.url) return false;
        const { muted: m, volume: v } = getVolume();
        a.muted = m;
        a.volume = isCoarsePointer() ? 1 : Math.max(0.01, v / 100);
        applySeek(a);
        tryPlay(a); // synchronously inside the gesture (iOS)
        return true;
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  // Element events
  useEffect(() => {
    const a = audioRef.current;
    if (!a) return;
    const on = () => latest.current.onAudible?.(true);
    const off = () => latest.current.onAudible?.(false);
    const meta = () => applySeek(a);
    const ended = () => {
      a.currentTime = startOf(a);
      latest.current.onElapsed?.(0);
      tryPlay(a);
    };
    const err = () => {
      if (latest.current.url) latest.current.onError?.();
    };
    a.addEventListener("playing", on);
    a.addEventListener("pause", off);
    a.addEventListener("waiting", off);
    a.addEventListener("loadedmetadata", meta);
    a.addEventListener("ended", ended);
    a.addEventListener("error", err);
    return () => {
      a.removeEventListener("playing", on);
      a.removeEventListener("pause", off);
      a.removeEventListener("waiting", off);
      a.removeEventListener("loadedmetadata", meta);
      a.removeEventListener("ended", ended);
      a.removeEventListener("error", err);
      latest.current.onAudible?.(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Play / pause / new clip or cut
  useEffect(() => {
    const a = audioRef.current;
    if (!a) return;
    if (!url) {
      a.pause();
      return;
    }
    applySeek(a);
    if (!playing) {
      a.pause();
      return;
    }
    tryPlay(a);
    const t = setTimeout(() => {
      if (a.paused) latest.current.onBlocked?.();
    }, BLOCKED_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, url, key]);

  // Volume / mute (phones: hardware buttons own the level)
  useEffect(() => {
    const a = audioRef.current;
    if (!a) return;
    const coarse = isCoarsePointer();
    a.volume = coarse ? 1 : Math.max(0, Math.min(1, volume / 100));
    a.muted = muted || (!coarse && volume === 0);
  }, [muted, volume, key]);

  // Replay: back to the cut
  const lastRestart = useRef(restartToken);
  useEffect(() => {
    if (lastRestart.current === restartToken) return;
    lastRestart.current = restartToken;
    const a = audioRef.current;
    if (!a || !url || a.readyState < 1) return;
    a.currentTime = startOf(a);
    latest.current.onElapsed?.(0);
    tryPlay(a);
     
  }, [restartToken, url]);

  // Progress + loop the snippet window
  useEffect(() => {
    if (!playing || !url) return;
    const id = setInterval(() => {
      const a = audioRef.current;
      if (!a || a.paused || seekedKey.current !== key) return;
      const start = startOf(a);
      const el = a.currentTime - start;
      if (el >= snippetSec) {
        a.currentTime = start;
        latest.current.onElapsed?.(0);
        return;
      }
      latest.current.onElapsed?.(Math.max(0, el));
    }, 250);
    return () => clearInterval(id);
     
  }, [playing, url, key, snippetSec]);

  return <audio ref={audioRef} src={url ?? undefined} preload="auto" playsInline aria-hidden className="hidden" />;
}

export default memo(PreviewSnippet);
