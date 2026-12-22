"use client";

import { memo, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowUpRight, Heart, MoreHorizontal, Pause, Play, RotateCcw, Send, User, Volume2, X } from "lucide-react";
import MusicSticker from "./MusicSticker";
import StoryImage from "./StoryImage";
import MagneticButton from "./game/MagneticButton";
import {
  DEFAULT_LOOK,
  FILTERS,
  STICKER_MAX_SCALE,
  STICKER_MIN_SCALE,
  filterCss,
  stickerHome,
  type StoryLook,
  type TrackSource,
} from "@/types/game";

/** Stickers are laid out at this frame width, then scaled to the real card */
export const DESIGN_W = 330;
/** Snap to a center guide when within SNAP_IN %, let go only past SNAP_OUT %.
 *  The gap (hysteresis) stops the sticker flickering on/off the guide. */
const SNAP_IN = 2.5;
const SNAP_OUT = 4.5;
/** Same idea for rotation snapping to 0 / 90 / 180 / 270 degrees */
const ROT_SNAP_IN = 4;
const ROT_SNAP_OUT = 7;
/** Horizontal swipe distance (px) that changes the filter */
const SWIPE_PX = 40;

export interface StickerTransform {
  x: number;
  y: number;
  scale: number;
  rotation: number;
}

export interface StoryEditor {
  /** Sticker moved / resized / rotated (committed when the gesture ends) */
  onChange: (t: StickerTransform) => void;
  /** Swipe on the photo: +1 = next filter, -1 = previous */
  onSwipe: (dir: 1 | -1) => void;
}

interface Props {
  imageUrl: string | null;
  track: {
    title: string;
    artist: string;
    thumbnail: string;
    /** "preview" = an iTunes 30s clip: labeled, with a link to the full song */
    source?: TrackSource;
    itunesId?: number | null;
  } | null;
  label: string;
  sublabel?: string;
  segments: number;
  activeIndex: number;
  elapsed: number;
  snippetSec: number;
  playing: boolean;
  /** Sound is actually coming out (playing, not buffering/muted): animates the sticker */
  stickerLive?: boolean;
  showTap: boolean;
  /** The browser refused to start playback on its own (autoplay policy):
   *  the one-tap fallback says so instead of a neutral "ready" prompt */
  blocked?: boolean;
  error?: string | null;
  onTogglePlay: () => void;
  onTap: () => void;
  /** Restart the snippet from its start */
  onReplay?: () => void;
  look?: StoryLook;
  /** Submission screen: edit the sticker, swipe for filters */
  editor?: StoryEditor;
  /** Rendered on top of the photo (e.g. floating reactions) */
  overlay?: React.ReactNode;
  /** Points at the frame of the card on screen (what "Save story" renders).
   *  Anything marked data-export-ignore is left out of the picture. */
  exportRef?: React.RefObject<HTMLDivElement | null>;
}

type Pt = { x: number; y: number };
type Gesture =
  | { mode: "drag"; start: StickerTransform; grab: Pt }
  | { mode: "pinch"; start: StickerTransform; d0: number; a0: number; mid0: Pt }
  | { mode: "resize" | "rotate"; start: StickerTransform; c: Pt; d0: number; a0: number };

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const deg = (rad: number) => (rad * 180) / Math.PI;
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const angle = (a: Pt, b: Pt) => deg(Math.atan2(b.y - a.y, b.x - a.x));

/** The full song on Apple Music (by catalog id, else a search) */
function appleMusicUrl(t: { title: string; artist: string; itunesId?: number | null }) {
  return t.itunesId
    ? `https://music.apple.com/song/${t.itunesId}`
    : `https://music.apple.com/search?term=${encodeURIComponent(`${t.artist} ${t.title}`)}`;
}

/** Tells the custom cursor a sticker gesture is in progress (html[data-gesturing]) */
function setGesturing(on: boolean) {
  const d = document.documentElement.dataset;
  if (on) d.gesturing = "";
  else delete d.gesturing;
}

/** Snap a value to a target with hysteresis (`wasSnapped` = it sat on the target last frame) */
function snapTo(v: number, target: number, inside: number, outside: number, wasSnapped: boolean) {
  return Math.abs(v - target) <= (wasSnapped ? outside : inside) ? target : v;
}

function snapRotation(r: number, prev: number) {
  const nearest = Math.round(r / 90) * 90;
  return snapTo(r, nearest, ROT_SNAP_IN, ROT_SNAP_OUT, prev % 90 === 0);
}

/** A realistic 9:16 Instagram Story frame. */
function StoryCard({
  imageUrl,
  track,
  label,
  sublabel = "Just now",
  segments,
  activeIndex,
  elapsed,
  snippetSec,
  playing,
  stickerLive = playing,
  showTap,
  blocked = false,
  error,
  onTogglePlay,
  onTap,
  onReplay,
  look = DEFAULT_LOOK,
  editor,
  overlay,
  exportRef,
}: Props) {
  const frameRef = useRef<HTMLDivElement>(null);
  /** Position + rotate layer (and the live pinch scale while a gesture runs) */
  const stickerRef = useRef<HTMLDivElement>(null);
  /** Size layer: `zoom` re-lays the sticker out at its real pixel size, so text
   *  and artwork are rasterized at native resolution instead of a small bitmap
   *  being scaled up by `transform: scale()` (the old source of blur). */
  const zoomRef = useRef<HTMLDivElement>(null);
  const guideX = useRef<HTMLDivElement>(null);
  const guideY = useRef<HTMLDivElement>(null);
  // Frame content size in px (0 until measured)
  const [size, setSize] = useState({ w: 0, h: 0 });
  const sizeRef = useRef(size);
  const unit = size.w > 0 ? size.w / DESIGN_W : 0.9; // frame width / DESIGN_W
  /** The sticker scale the size layer's zoom was last rendered with */
  const baseScale = useRef(1);
  const [selected, setSelected] = useState(false);
  const progress = snippetSec > 0 ? Math.min(1, elapsed / snippetSec) : 0;

  // Keep the sticker the same size relative to the frame on every screen
  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const { width: w, height: h } = entry.contentRect;
      if (w > 0) {
        sizeRef.current = { w, h };
        setSize({ w, h });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // During a story swap the old and new cards are both mounted: the one leaving
  // must not clear the ref the new one has just taken.
  useEffect(() => {
    const el = frameRef.current;
    if (!exportRef || !el) return;
    exportRef.current = el;
    return () => {
      if (exportRef.current === el) exportRef.current = null;
    };
  }, [exportRef]);

  /* ------------------------- sticker transform ------------------------- */
  const home = stickerHome(look.sticker);
  const t: StickerTransform = {
    x: look.x ?? (track ? home.x : 50),
    y: look.y ?? (track ? home.y : 64),
    scale: track ? look.scale : 1,
    rotation: track ? look.rotation : 0,
  };
  const live = useRef<StickerTransform>(t);
  const pointers = useRef(new Map<number, Pt>());
  const gesture = useRef<Gesture | null>(null);
  const rect = useRef<DOMRect | null>(null);
  const raf = useRef(0);
  const swipe = useRef<{ x: number; y: number; id: number } | null>(null);
  const lastInv = useRef("");

  /** Sticker center, snapped to whole pixels once the frame is measured
   *  (fractional offsets smear text and hairline borders) */
  const posOf = (v: StickerTransform, s: { w: number; h: number }) =>
    s.w > 0
      ? { left: `${Math.round((v.x / 100) * s.w)}px`, top: `${Math.round((v.y / 100) * s.h)}px` }
      : { left: `${v.x}%`, top: `${v.y}%` };

  /** Write the live transform straight to the DOM (no React render per frame) */
  const paint = () => {
    raf.current = 0;
    const el = stickerRef.current;
    if (!el) return;
    const v = live.current;
    const g = gesture.current;
    const u = sizeRef.current.w > 0 ? sizeRef.current.w / DESIGN_W : 0.9;
    const pos = posOf(v, sizeRef.current);
    el.style.left = pos.left;
    el.style.top = pos.top;
    if (g) {
      // Mid-gesture: the size layer keeps its zoom; the live resize is a cheap
      // composited scale on its own layer (will-change only while gesturing)
      el.style.willChange = "transform";
      el.style.transform = `rotate(${v.rotation}deg) scale(${v.scale / baseScale.current})`;
    } else {
      // At rest: bake the size back into zoom so it re-rasterizes crisp
      el.style.willChange = "";
      el.style.transform = `rotate(${v.rotation}deg)`;
      if (zoomRef.current) zoomRef.current.style.zoom = String(u * v.scale);
      baseScale.current = v.scale;
    }
    const inv = String(1 / (u * v.scale));
    if (inv !== lastInv.current) {
      lastInv.current = inv; // inherited CSS var: only write it when scale changes
      el.style.setProperty("--inv", inv);
    }
    const moving = g?.mode === "drag" || g?.mode === "pinch";
    if (guideX.current) guideX.current.style.opacity = moving && v.x === 50 ? "1" : "0";
    if (guideY.current) guideY.current.style.opacity = moving && v.y === 50 ? "1" : "0";
  };
  const schedule = () => {
    if (!raf.current) raf.current = requestAnimationFrame(paint);
  };
  useEffect(
    () => () => {
      cancelAnimationFrame(raf.current);
      setGesturing(false);
    },
    []
  );

  const toPct = (p: Pt) => {
    const r = rect.current!;
    return { x: ((p.x - r.left) / r.width) * 100, y: ((p.y - r.top) / r.height) * 100 };
  };
  const snapPos = (x: number, y: number) => {
    const nx = clamp(x, 4, 96);
    const ny = clamp(y, 6, 94);
    const prev = live.current;
    return {
      x: snapTo(nx, 50, SNAP_IN, SNAP_OUT, prev.x === 50),
      y: snapTo(ny, 50, SNAP_IN, SNAP_OUT, prev.y === 50),
    };
  };
  const center = (): Pt => {
    const r = rect.current!;
    return {
      x: r.left + (live.current.x / 100) * r.width,
      y: r.top + (live.current.y / 100) * r.height,
    };
  };

  const startDrag = (p: Pt) => {
    const c = toPct(p);
    live.current = { ...t, ...pickLive() };
    gesture.current = {
      mode: "drag",
      start: { ...live.current },
      grab: { x: c.x - live.current.x, y: c.y - live.current.y },
    };
  };
  const startPinch = () => {
    const [a, b] = [...pointers.current.values()];
    gesture.current = {
      mode: "pinch",
      start: { ...live.current },
      d0: Math.max(1, dist(a, b)),
      a0: angle(a, b),
      mid0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    };
  };
  /** The current live transform while gesturing, else the props */
  const pickLive = () => (gesture.current ? live.current : t);

  const commit = () => {
    cancelAnimationFrame(raf.current);
    raf.current = 0;
    gesture.current = null;
    setGesturing(false); // custom cursor leaves its grab state
    const v = live.current;
    // Round first, so the DOM paint and the next React render agree exactly
    live.current = {
      x: Math.round(v.x * 10) / 10,
      y: Math.round(v.y * 10) / 10,
      scale: Math.round(v.scale * 100) / 100,
      rotation: Math.round(v.rotation),
    };
    paint(); // hides the guides, drops will-change, re-rasterizes at rest
    editor?.onChange({ ...live.current });
  };

  const onDown = (e: React.PointerEvent) => {
    if (!editor) return;
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-gesture]");
    const kind = el?.dataset.gesture;
    const p = { x: e.clientX, y: e.clientY };

    if (kind) {
      if (!gesture.current) baseScale.current = t.scale; // the zoom React rendered
      setGesturing(true);
      frameRef.current!.setPointerCapture(e.pointerId);
      rect.current = frameRef.current!.getBoundingClientRect();
      pointers.current.set(e.pointerId, p);
      setSelected(true);
      if (kind === "sticker") {
        if (pointers.current.size === 1) startDrag(p);
        else startPinch();
      } else {
        live.current = { ...pickLive() };
        const c = center();
        gesture.current = {
          mode: kind as "resize" | "rotate",
          start: { ...live.current },
          c,
          d0: Math.max(1, dist(p, c)),
          a0: angle(c, p),
        };
      }
      return;
    }

    // Second finger on the photo while the sticker is held: pinch / twist it
    if (gesture.current && pointers.current.size === 1) {
      frameRef.current!.setPointerCapture(e.pointerId);
      pointers.current.set(e.pointerId, p);
      startPinch();
      return;
    }

    // Plain tap / swipe on the photo
    if (selected) setSelected(false);
    swipe.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
  };

  const onMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    const p = { x: e.clientX, y: e.clientY };
    pointers.current.set(e.pointerId, p);
    const g = gesture.current;
    if (!g) return;

    if (g.mode === "drag") {
      const c = toPct(p);
      live.current = { ...live.current, ...snapPos(c.x - g.grab.x, c.y - g.grab.y) };
    } else if (g.mode === "pinch" && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const r = rect.current!;
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const pos = snapPos(
        g.start.x + ((mid.x - g.mid0.x) / r.width) * 100,
        g.start.y + ((mid.y - g.mid0.y) / r.height) * 100
      );
      live.current = {
        ...pos,
        scale: clamp((g.start.scale * dist(a, b)) / g.d0, STICKER_MIN_SCALE, STICKER_MAX_SCALE),
        rotation: snapRotation(g.start.rotation + angle(a, b) - g.a0, live.current.rotation),
      };
    } else if (g.mode === "resize") {
      live.current = {
        ...live.current,
        scale: clamp((g.start.scale * dist(p, g.c)) / g.d0, STICKER_MIN_SCALE, STICKER_MAX_SCALE),
      };
    } else if (g.mode === "rotate") {
      live.current = {
        ...live.current,
        rotation: snapRotation(g.start.rotation + angle(g.c, p) - g.a0, live.current.rotation),
      };
    }
    schedule();
  };

  const onUp = (e: React.PointerEvent) => {
    if (pointers.current.has(e.pointerId)) {
      pointers.current.delete(e.pointerId);
      const g = gesture.current;
      if (g?.mode === "pinch" && pointers.current.size === 1) {
        // One finger lifted: keep dragging with the other, no jump
        const [rest] = [...pointers.current.values()];
        const c = toPct(rest);
        gesture.current = {
          mode: "drag",
          start: { ...live.current },
          grab: { x: c.x - live.current.x, y: c.y - live.current.y },
        };
        return;
      }
      if (pointers.current.size === 0 && g) commit();
      return;
    }

    const s = swipe.current;
    swipe.current = null;
    if (!editor || !s || s.id !== e.pointerId) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(dy) * 1.5) {
      editor.onSwipe(dx < 0 ? 1 : -1); // swipe left = next filter, like Instagram
    }
  };

  const filterName = FILTERS.find((f) => f.key === look.filter)?.label ?? "Normal";
  // No song yet: viewers see a "Pick a song…" placeholder, but the editor shows
  // nothing until the player adds a sticker themselves (Look step)
  const showSticker = look.sticker !== "none" || (!track && !editor);
  const handles = Boolean(editor && selected && showSticker);
  const inv = 1 / (unit * t.scale);

  return (
    <div
      ref={frameRef}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      style={editor ? { touchAction: "pan-y" } : undefined}
      className="immersive relative mx-auto h-[calc(var(--card-w)*16/9)] w-[var(--card-w)] shrink-0 select-none [--card-w:var(--story-w)] overflow-hidden rounded-[22px] border-2 border-[var(--ink)] bg-neutral-900 text-white shadow-[6px_6px_0_var(--shadow-ink)]"
    >
      {imageUrl ? (
        <StoryImage key={imageUrl} src={imageUrl} filter={filterCss(look.filter)} />
      ) : (
        <div className="absolute inset-0 bg-neutral-800" />
      )}

      <div className="fade-top pointer-events-none absolute inset-x-0 top-0 h-32" />
      <div data-export-ignore className="fade-bottom pointer-events-none absolute inset-x-0 bottom-0 h-32" />

      {/* Instagram-style segmented progress bars (transform-only animation) */}
      <div data-export-ignore className="pointer-events-none absolute inset-x-3 top-3 z-10 flex gap-1">
        {Array.from({ length: segments }).map((_, i) => (
          <div key={i} className="h-[3px] flex-1 overflow-hidden rounded-full bg-white/30">
            <div
              className={`h-full origin-left rounded-full bg-white will-change-transform ${
                i === activeIndex && progress > 0.02 ? "transition-transform duration-300 ease-linear" : ""
              }`}
              style={{
                transform: `scaleX(${i < activeIndex ? 1 : i === activeIndex ? progress : 0})`,
              }}
            />
          </div>
        ))}
      </div>

      {/* IG header. The only part of a saved story above the sticker: anything
          else added up here must be put back on top in lib/exportScene.ts too */}
      <div data-export-part="header" className="absolute inset-x-3 top-7 z-20 flex items-center justify-between">
        <div className="pointer-events-none flex min-w-0 items-center gap-2">
          <div className="story-ring">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-neutral-900">
              <User size={16} />
            </div>
          </div>
          <p className="truncate text-[0.8125rem] font-semibold drop-shadow">
            {label}
            <span className="font-normal text-white/70"> • {sublabel}</span>
          </p>
        </div>
        <div data-export-ignore className="glass-float flex shrink-0 items-center rounded-full px-0.5">
          <button
            onClick={onTogglePlay}
            aria-label={playing ? "Pause" : "Play"}
            className="rounded-full p-1.5 hover:bg-white/10"
          >
            {playing ? <Pause size={17} /> : <Play size={17} />}
          </button>
          {onReplay && track && (
            <button
              onClick={onReplay}
              aria-label="Replay snippet"
              className="rounded-full p-1.5 hover:bg-white/10"
            >
              <RotateCcw size={16} />
            </button>
          )}
          <MoreHorizontal size={17} aria-hidden className="mx-1 opacity-80" />
          <X size={19} aria-hidden className="mr-1 opacity-80" />
        </div>
      </div>

      {/* 30s preview: say so, and point to the full song */}
      {track?.source === "preview" && (
        <div data-export-ignore className="absolute left-3 top-[4.25rem] z-20 flex items-center gap-1.5 text-[0.6875rem] font-semibold">
          <span className="glass-float pointer-events-none rounded-full px-2.5 py-1 text-white/85">30s preview</span>
          <a
            href={appleMusicUrl(track)}
            target="_blank"
            rel="noopener noreferrer"
            onPointerDown={(e) => e.stopPropagation()}
            className="glass-float flex items-center gap-0.5 rounded-full px-2.5 py-1 text-white/85 underline-offset-2 hover:text-white hover:underline"
          >
            Listen on Apple Music <ArrowUpRight size={12} aria-hidden />
          </a>
        </div>
      )}

      {/* Snap guides (shown by paint() while dragging) */}
      {editor && (
        <>
          <div
            ref={guideX}
            className="snap-guide pointer-events-none absolute inset-y-0 left-1/2 z-10 w-px -translate-x-1/2 opacity-0 transition-opacity duration-100"
          />
          <div
            ref={guideY}
            className="snap-guide pointer-events-none absolute inset-x-0 top-1/2 z-10 h-px -translate-y-1/2 opacity-0 transition-opacity duration-100"
          />
        </>
      )}

      {/* Music sticker, in separate layers:
          1. position + rotate: a 0x0 anchor at the center point (whole px);
             a live pinch adds a temporary scale here, never in a transition
          2. size: `zoom` (frame scale x sticker scale), centred on the anchor
             by flex layout, so it renders at native resolution
          3. idle bob animation, 4. the gesture hit area */}
      {showSticker && (
        <div
          ref={stickerRef}
          data-export-part="sticker"
          className="pointer-events-none absolute z-10 flex h-0 w-0 items-center justify-center"
          style={
            {
              ...posOf(t, size),
              transform: `rotate(${t.rotation}deg)`,
              "--inv": inv,
            } as React.CSSProperties
          }
        >
          <div ref={zoomRef} className="design-units shrink-0" style={{ width: DESIGN_W, zoom: unit * t.scale }}>
          {/* Idle float only in playback; while editing the sticker holds still */}
          <div
            className={`flex w-full justify-center ${editor ? "" : "sticker-bob"}`}
            style={{ animationPlayState: stickerLive ? "running" : "paused" }}
          >
            <div
              data-gesture={editor ? "sticker" : undefined}
              style={editor ? { touchAction: "none", pointerEvents: "auto" } : undefined}
              className={`relative ${editor ? "cursor-move" : ""}`}
            >
              <div key={track ? look.sticker : "empty"} className="sticker-in">
                <MusicSticker
                  track={track}
                  playing={stickerLive}
                  elapsed={elapsed}
                  snippetSec={snippetSec}
                  variant={track ? look.sticker : "pill"}
                />
              </div>
              {handles && <SelectionBox />}
            </div>
          </div>
          </div>
        </div>
      )}

      {/* Filter name flashes in when you swipe */}
      {editor && (
        <AnimatePresence initial={false}>
          <motion.div
            key={look.filter}
            initial={{ opacity: 0, scale: 0.92 }}
            animate={{ opacity: [0, 1, 1, 0], scale: [0.92, 1, 1, 1] }}
            exit={{ opacity: 0 }}
            transition={{ duration: 1.3, times: [0, 0.15, 0.7, 1] }}
            className="pointer-events-none absolute inset-x-0 top-[38%] z-20 flex justify-center"
          >
            <span className="glass-float rounded-full px-4 py-1.5 text-lg font-bold tracking-wide">
              {filterName}
            </span>
          </motion.div>
        </AnimatePresence>
      )}

      {overlay && <div data-export-ignore className="contents">{overlay}</div>}

      {/* Fake IG reply bar */}
      <div data-export-ignore className="pointer-events-none absolute inset-x-3 bottom-3 z-10 flex items-center gap-3">
        <div className="glass-float flex-1 truncate rounded-full px-4 py-2 text-sm text-white/85">
          {editor
            ? selected
              ? "Pinch or use the handles to resize & rotate"
              : showSticker
              ? "Swipe for filters · tap the sticker to edit"
              : "Swipe for filters"
            : "Send message"}
        </div>
        <Heart size={22} aria-hidden />
        <Send size={22} aria-hidden />
      </div>

      {/* Autoplay-safe one-tap fallback, in the game's print style. The whole
          scrim is a tap target; the button is the visible / keyboard one. */}
      <AnimatePresence>
        {showTap && (
          <motion.div
            key="tap"
            data-export-ignore
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, pointerEvents: "none" }}
            transition={{ duration: 0.2, ease: "easeOut" }}
            onClick={(e) => {
              e.stopPropagation(); // never falls through to the card / sticker
              onTap();
            }}
            data-audio-tap
            className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-4 bg-[color-mix(in_oklab,var(--ink)_55%,transparent)] px-6 text-center backdrop-blur-sm"
          >
            <motion.span
              initial={{ opacity: 0, scale: 1.4, rotate: -10 }}
              animate={{ opacity: 1, scale: 1, rotate: -4 }}
              transition={{ type: "spring", bounce: 0.45, duration: 0.45, delay: 0.05 }}
              className="stamp"
            >
              {blocked ? "Your browser hit pause" : "Ready when you are"}
            </motion.span>
            <motion.div
              initial={{ opacity: 0, y: 12, scale: 0.9 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ type: "spring", bounce: 0.4, duration: 0.5, delay: 0.1 }}
            >
              <MagneticButton
                onClick={(e) => {
                  e.stopPropagation();
                  onTap();
                }}
                className="flex items-center gap-3 rounded-2xl px-8 py-4 text-2xl"
              >
                {blocked ? (
                  <>
                    <Volume2 size={22} strokeWidth={2.6} aria-hidden /> Tap for sound
                  </>
                ) : (
                  <>
                    <Play size={22} fill="currentColor" aria-hidden /> Play
                  </>
                )}
              </MagneticButton>
            </motion.div>
            <p className="max-w-[13.75rem] text-xs font-medium text-white/75 drop-shadow">
              {blocked ? "One tap and the track drops." : "Tap to hear the track."}
            </p>
          </motion.div>
        )}
      </AnimatePresence>

      {error && (
        <div data-export-ignore className="absolute inset-x-6 top-24 z-30 rounded-xl bg-red-500/80 px-3 py-2 text-center text-xs font-medium backdrop-blur">
          {error}
        </div>
      )}
    </div>
  );
}

/** Canva-style box: 4 corner resize handles + a rotate handle. Sizes stay
 *  constant on screen thanks to the --inv (1 / scale) variable. */
function SelectionBox() {
  const handle =
    "absolute h-3.5 w-3.5 rounded-full border-2 border-white bg-pink-500 shadow-md [transform:translate(-50%,-50%)_scale(var(--inv))] before:absolute before:-inset-[15px] before:content-['']";
  return (
    <div
      className="pointer-events-none absolute -inset-2 rounded-xl"
      style={{
        outline: "calc(1.5px * var(--inv)) solid rgba(255,255,255,0.9)",
        boxShadow: "0 0 0 calc(3px * var(--inv)) rgba(0,0,0,0.15)",
      }}
    >
      {[
        ["0%", "0%", "nwse-resize"],
        ["100%", "0%", "nesw-resize"],
        ["0%", "100%", "nesw-resize"],
        ["100%", "100%", "nwse-resize"],
      ].map(([left, top, cursor]) => (
        <span
          key={`${left}${top}`}
          data-gesture="resize"
          className={`${handle} pointer-events-auto`}
          style={{ left, top, cursor, touchAction: "none" }}
        />
      ))}
      {/* Rotate handle on a short stem above the box */}
      <span
        className="absolute left-1/2 top-0 w-px bg-white/90"
        style={{ height: "calc(22px * var(--inv))", transform: "translate(-50%, -100%)" }}
      />
      <span
        data-gesture="rotate"
        className="pointer-events-auto absolute left-1/2 flex h-6 w-6 cursor-grab items-center justify-center rounded-full border-2 border-white bg-neutral-900 shadow-md before:absolute before:-inset-[10px] before:content-['']"
        style={{
          top: "calc(-22px * var(--inv))",
          transform: "translate(-50%, -100%) scale(var(--inv))",
          touchAction: "none",
        }}
      >
        <RotateCcw size={12} />
      </span>
    </div>
  );
}

export default memo(StoryCard);
