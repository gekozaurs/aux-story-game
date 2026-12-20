"use client";

import { useSyncExternalStore } from "react";

/** Player volume, shared by every story player and saved across rounds and rooms */
export interface VolumeState {
  volume: number; // 0..100
  muted: boolean;
}

const KEY = "aux-volume";
const DEFAULT: VolumeState = { volume: 80, muted: false };
const listeners = new Set<() => void>();
let snapshot: VolumeState | null = null;

function load(): VolumeState {
  if (snapshot) return snapshot;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null");
    snapshot =
      raw && typeof raw.volume === "number"
        ? { volume: Math.min(100, Math.max(0, raw.volume)), muted: Boolean(raw.muted) }
        : DEFAULT;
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
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* private mode */
  }
  listeners.forEach((l) => l());
}

export function useVolume(): VolumeState {
  return useSyncExternalStore(subscribe, load, () => DEFAULT);
}
