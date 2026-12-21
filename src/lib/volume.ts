"use client";

import { useSyncExternalStore } from "react";

/** Player volume, shared by every story player and saved across rounds and rooms */
export interface VolumeState {
  volume: number; // 0..100
  muted: boolean;
}

const KEY = "aux-volume";
const DEFAULT: VolumeState = { volume: 80, muted: false };
/** Phones: the hardware buttons own the level, so the player runs at full */
const TOUCH_DEFAULT: VolumeState = { volume: 100, muted: false };
const listeners = new Set<() => void>();
let snapshot: VolumeState | null = null;

/**
 * Touch-first device (phone / tablet). There, iOS ignores the player's
 * setVolume entirely and Android stacks it under the hardware level, so the
 * in-game slider is hidden and nothing is persisted: a stale "0" or "muted"
 * saved earlier can never leave a phone silent.
 */
export function isCoarsePointer() {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(pointer: coarse)").matches && !window.matchMedia("(any-pointer: fine)").matches;
}

function load(): VolumeState {
  if (snapshot) return snapshot;
  if (isCoarsePointer()) {
    snapshot = TOUCH_DEFAULT; // mute is session-only on phones
    return snapshot;
  }
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null");
    snapshot =
      raw && typeof raw.volume === "number"
        ? { volume: Math.min(100, Math.max(0, raw.volume)), muted: Boolean(raw.muted) }
        : DEFAULT;
    // An old save of volume 0 would mute every future track: restore an audible level
    if (snapshot.volume === 0) snapshot = { volume: DEFAULT.volume, muted: true };
  } catch {
    snapshot = DEFAULT;
  }
  return snapshot;
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  // Another tab changed it
  const onStorage = (e: StorageEvent) => {
    if (e.key !== KEY) return;
    snapshot = null;
    cb();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", onStorage);
  };
}

export function setVolume(patch: Partial<VolumeState>) {
  const next = { ...load(), ...patch };
  next.volume = Math.round(Math.min(100, Math.max(0, next.volume)));
  snapshot = next;
  if (!isCoarsePointer()) {
    try {
      // Never persist a level of 0: save it as "muted" at a sane level instead,
      // so un-muting (or the next session) is never silent
      const saved = next.volume === 0 ? { volume: DEFAULT.volume, muted: true } : next;
      localStorage.setItem(KEY, JSON.stringify(saved));
    } catch {
      /* private mode */
    }
  }
  listeners.forEach((l) => l());
}

/** Current value, synchronously (for gesture handlers that can not wait for a render) */
export function getVolume(): VolumeState {
  return load();
}

export function useVolume(): VolumeState {
  return useSyncExternalStore(subscribe, load, () => DEFAULT);
}
