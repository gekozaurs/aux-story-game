"use client";

import { useEffect } from "react";

/**
 * Mobile audio unlock.
 *
 * iOS Safari and Android Chrome only start sound from inside a user gesture,
 * and on iOS the YouTube iframe's playVideo() has to be called *synchronously*
 * in that gesture's handler (a setState → effect → playVideo chain is too
 * late). So players register a `kick` here, and one global capture-phase
 * listener calls every waiting player's kick right inside the tap/keypress.
 * AudioContexts (Web Audio SFX) can register too and get resumed the same way.
 */

export interface AudioUnlockEntry {
  /** True while this player wants sound but the browser hasn't let it start */
  wants: () => boolean;
  /** Start / unmute playback. Runs synchronously inside the gesture. */
  kick: () => void;
}

const entries = new Set<AudioUnlockEntry>();
const contexts = new Set<AudioContext>();
let unlocked = false;
let installed = false;

/** True once the person has interacted with the page (sound may autoplay) */
export function isAudioUnlocked() {
  return unlocked;
}

export function markAudioUnlocked() {
  unlocked = true;
}

/** Register a player; returns the unregister function */
export function registerAudioPlayer(entry: AudioUnlockEntry) {
  installAudioUnlock();
  entries.add(entry);
  return () => {
    entries.delete(entry);
  };
}

/** Register an AudioContext so the first gesture resumes it; returns the unregister function */
export function registerAudioContext(ctx: AudioContext) {
  installAudioUnlock();
  contexts.add(ctx);
  return () => {
    contexts.delete(ctx);
  };
}

/**
 * Kick every waiting player now. Call synchronously from a click handler
 * (e.g. a "sound on" toggle) so the browser counts it as part of the gesture.
 */
export function kickAudioPlayers() {
  unlocked = true;
  for (const entry of entries) {
    try {
      if (entry.wants()) entry.kick();
    } catch {
      /* a player that isn't ready yet: the next gesture retries */
    }
  }
}

function onGesture(e: Event) {
  // Escape / modifier keys aren't activation-triggering: don't burn effort on them
  if (e instanceof KeyboardEvent && (e.key === "Escape" || e.key === "Shift" || e.key === "Tab")) return;
  // Explicit "tap for sound" buttons kick from their own onClick: kicking on
  // their pointerdown too could swap the UI before the click lands
  const t = e.target;
  if (t instanceof Element && t.closest("[data-audio-tap]")) unlocked = true;
  else kickAudioPlayers();
  for (const ctx of contexts) {
    try {
      if (ctx.state === "suspended") void ctx.resume().catch(() => {});
    } catch {
      /* closed context */
    }
  }
}

/**
 * Install the global gesture listeners (idempotent). Activation-triggering
 * events differ by input: touch → pointerup / touchend / click, mouse →
 * pointerdown / mousedown, keyboard → keydown. Listening to all of them means
 * whichever one the browser counts as "the gesture" runs the kick.
 */
export function installAudioUnlock() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  const opts: AddEventListenerOptions = { capture: true, passive: true };
  for (const type of ["pointerdown", "pointerup", "touchend", "mousedown", "click", "keydown"]) {
    window.addEventListener(type, onGesture, opts);
  }
}

/** Mount once per room screen: makes the first tap anywhere unlock audio */
export function useAudioUnlock() {
  useEffect(() => {
    installAudioUnlock();
  }, []);
}
