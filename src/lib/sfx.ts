"use client";

// Title-screen sound effects, synthesized with the Web Audio API (no files).
//
// One lazily created AudioContext for the whole app. It is only ever created
// inside a user gesture (and only once the browser reports user activation),
// so browsers never log "The AudioContext was not allowed to start". Every
// public function is a safe no-op when Web Audio is missing, blocked, the
// context is suspended, or the player has muted the effects.
//
// Graph: voices -> master gain -> destination. One white-noise buffer is
// generated when the context is created and shared by every voice.

const MUTE_KEY = "aux-sfx-muted";
/** Overall level: these are accents, not music */
const MASTER = 0.55;

type Ctx = AudioContext;

let ctx: Ctx | null = null;
let master: GainNode | null = null;
let noise: AudioBuffer | null = null;
let failed = false;

/* ------------------------------------------------------------------ */
/* Mute state (persisted, external store for useSyncExternalStore)     */
/* ------------------------------------------------------------------ */

let muted: boolean | null = null;
const listeners = new Set<() => void>();

function readMuted(): boolean {
  if (muted !== null) return muted;
  try {
    muted = typeof window !== "undefined" && window.localStorage.getItem(MUTE_KEY) === "1";
  } catch {
    muted = false;
  }
  return muted;
}

export function subscribeMuted(cb: () => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

/** Client snapshot for useSyncExternalStore */
export function getMuted(): boolean {
  return readMuted();
}

/** Server / hydration snapshot: sound on, so markup matches until mount */
export function getMutedServer(): boolean {
  return false;
}

export function setMuted(next: boolean) {
  muted = next;
  try {
    window.localStorage.setItem(MUTE_KEY, next ? "1" : "0");
  } catch {
    /* private mode */
  }
  try {
    if (ctx && master) {
      const t = ctx.currentTime;
      master.gain.cancelScheduledValues(t);
      master.gain.setTargetAtTime(next ? 0 : MASTER, t, 0.015);
    }
  } catch {
    /* ignore */
  }
  if (next) scratchStop();
  listeners.forEach((l) => l());
}

/* ------------------------------------------------------------------ */
/* Context                                                             */
/* ------------------------------------------------------------------ */

/** True once the page has had a user gesture (or the browser can't tell us). */
function activated() {
  const ua = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation;
  return ua ? ua.hasBeenActive : true;
}

/**
 * Create (first call) and resume the shared context. Call it from a user
 * gesture handler: pointerdown/pointerup/click/keydown/touchend.
 * Returns the context only if it is usable right now.
 */
export function unlock(): Ctx | null {
  if (typeof window === "undefined" || failed || readMuted()) return null;
  try {
    if (!ctx) {
      if (!activated()) return null;
      const AC =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) {
        failed = true;
        return null;
      }
      ctx = new AC({ latencyHint: "interactive" });
      master = ctx.createGain();
      master.gain.value = MASTER;
      master.connect(ctx.destination);
      const len = Math.floor(ctx.sampleRate * 2);
      noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    // "suspended" (autoplay) or "interrupted" (iOS call / tab switch)
    if (ctx.state !== "running" && ctx.state !== "closed") ctx.resume().catch(() => {});
    return ctx.state === "closed" ? null : ctx;
  } catch {
    failed = true;
    ctx = null;
    master = null;
    return null;
  }
}

/** True once the context exists and is running (no need to keep listening for gestures). */
export function isUnlocked() {
  return !!ctx && ctx.state === "running";
}

/** Park the context when the title screen goes away; the next gesture resumes it. */
export function sleep() {
  scratchStop();
  try {
    if (ctx && ctx.state === "running") ctx.suspend().catch(() => {});
  } catch {
    /* ignore */
  }
}

/** Context + master, only if we may make a sound right now. */
function ready(): { c: Ctx; out: GainNode; buf: AudioBuffer } | null {
  if (readMuted()) return null;
  const c = unlock();
  if (!c || !master || !noise) return null;
  return { c, out: master, buf: noise };
}

/* ------------------------------------------------------------------ */
/* One-shots                                                           */
/* ------------------------------------------------------------------ */

function noiseBurst(
  c: Ctx,
  out: AudioNode,
  buf: AudioBuffer,
  at: number,
  dur: number,
  peak: number,
  hp: number
) {
  const src = c.createBufferSource();
  src.buffer = buf;
  const f = c.createBiquadFilter();
  f.type = "highpass";
  f.frequency.value = hp;
  const g = c.createGain();
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(peak, at + 0.0015);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  src.connect(f).connect(g).connect(out);
  src.start(at, Math.random() * (buf.duration - dur - 0.01));
  src.stop(at + dur + 0.02);
  src.onended = () => {
    src.disconnect();
    f.disconnect();
    g.disconnect();
  };
}

function thump(c: Ctx, out: AudioNode, at: number, from: number, to: number, dur: number, peak: number) {
  const o = c.createOscillator();
  o.type = "sine";
  o.frequency.setValueAtTime(from, at);
  o.frequency.exponentialRampToValueAtTime(to, at + dur * 0.8);
  const g = c.createGain();
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(peak, at + 0.003);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(out);
  o.start(at);
  o.stop(at + dur + 0.02);
  o.onended = () => {
    o.disconnect();
    g.disconnect();
  };
}

/**
 * Crisp key click / vinyl pop: a few ms of high-passed noise over a tiny
 * low thump. For secondary keys (Join room, How to play, back, toggles).
 */
export function click() {
  try {
    const r = ready();
    if (!r) return;
    const { c, out, buf } = r;
    const t = c.currentTime + 0.002;
    noiseBurst(c, out, buf, t, 0.018, 0.5, 3200);
    thump(c, out, t, 190, 90, 0.07, 0.35);
  } catch {
    /* never throw from a sound */
  }
}

/**
 * Needle drop: the stylus lands (thump + bright tick), then two little
 * surface crackles. For the primary keys (Create room, Join ▶).
 */
export function needleDrop() {
  try {
    const r = ready();
    if (!r) return;
    const { c, out, buf } = r;
    const t = c.currentTime + 0.002;
    thump(c, out, t, 150, 48, 0.16, 0.7);
    noiseBurst(c, out, buf, t, 0.03, 0.55, 2400);
    noiseBurst(c, out, buf, t + 0.045 + Math.random() * 0.02, 0.012, 0.22, 4200);
    noiseBurst(c, out, buf, t + 0.1 + Math.random() * 0.03, 0.009, 0.14, 5000);
  } catch {
    /* never throw from a sound */
  }
}

/* ------------------------------------------------------------------ */
/* Scratch voice                                                       */
/* ------------------------------------------------------------------ */

interface Voice {
  src: AudioBufferSourceNode;
  osc: OscillatorNode;
  oscGain: GainNode;
  bp: BiquadFilterNode;
  g: GainNode;
  last: number;
}

let voice: Voice | null = null;

/** Start the continuous scratch voice (silent until the record moves). Call on drag start. */
export function scratchStart() {
  try {
    if (voice) return;
    const r = ready();
    if (!r) return;
    const { c, out, buf } = r;
    const t = c.currentTime;
    // Looped noise: playbackRate follows the hand, like dragging a groove under the needle
    const src = c.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.playbackRate.value = 0.5;
    // A low pitched body under the hiss gives the "wikka" its vowel
    const osc = c.createOscillator();
    osc.type = "triangle";
    osc.frequency.value = 90;
    const oscGain = c.createGain();
    oscGain.gain.value = 0.35;
    const bp = c.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 800;
    bp.Q.value = 1.4;
    const g = c.createGain();
    g.gain.setValueAtTime(0, t);
    src.connect(bp);
    osc.connect(oscGain).connect(bp);
    bp.connect(g).connect(out);
    src.start(t, Math.random() * buf.duration);
    osc.start(t);
    voice = { src, osc, oscGain, bp, g, last: -1 };
  } catch {
    voice = null;
  }
}

/**
 * Drive the voice from the record's angular speed (deg/s, absolute). Cheap:
 * a handful of setTargetAtTime calls, skipped when the speed barely changed.
 */
export function scratchUpdate(speed: number) {
  const v = voice;
  if (!v || !ctx) return;
  try {
    const s = Math.min(1, Math.max(0, speed / 1100));
    if (Math.abs(s - v.last) < 0.01) return;
    v.last = s;
    const t = ctx.currentTime;
    const k = 0.025;
    // Gain falls to nothing when the hand holds the record still
    v.g.gain.setTargetAtTime(s < 0.02 ? 0 : 0.32 * Math.pow(s, 0.75), t, k);
    v.bp.frequency.setTargetAtTime(450 + 3200 * s, t, k);
    v.src.playbackRate.setTargetAtTime(0.35 + 1.9 * s, t, k);
    v.osc.frequency.setTargetAtTime(70 + 360 * s, t, k);
  } catch {
    /* ignore */
  }
}

/** Ramp out, stop and disconnect the scratch voice. Call on drag end and unmount. */
export function scratchStop() {
  const v = voice;
  voice = null;
  if (!v) return;
  try {
    const c = v.g.context;
    const t = c.currentTime;
    v.g.gain.cancelScheduledValues(t);
    v.g.gain.setTargetAtTime(0, t, 0.03);
    v.src.stop(t + 0.2);
    v.osc.stop(t + 0.2);
    v.src.onended = () => {
      try {
        v.src.disconnect();
        v.osc.disconnect();
        v.oscGain.disconnect();
        v.bp.disconnect();
        v.g.disconnect();
      } catch {
        /* already gone */
      }
    };
  } catch {
    try {
      v.g.disconnect();
    } catch {
      /* ignore */
    }
  }
}
