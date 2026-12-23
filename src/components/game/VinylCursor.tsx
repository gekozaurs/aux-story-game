"use client";

import { memo, useEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { scrub } from "@/lib/scrub";

const FINE = "(hover: hover) and (pointer: fine)";
const INTERACTIVE =
  'button:not(:disabled), a[href], label, select, summary, [role="button"], [role="radio"], [role="tab"], [role="slider"], input[type="checkbox"], input[type="radio"], input[type="range"], [data-cursor="hover"]';
const TEXT = 'input:not([type="checkbox"]):not([type="radio"]):not([type="range"]), textarea, [contenteditable="true"]';
const GRAB = '[data-gesture], [data-cursor="grab"]';

function subscribe(cb: () => void) {
  const mq = window.matchMedia(FINE);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}
const isFine = () => window.matchMedia(FINE).matches;

/** Further than any screen reaches, in px */
const FAR = 10_000;

/** Moves an element to a point */
function mover(el: HTMLElement, at: { x: number; y: number }) {
  const x = scrub(el, "translate", -FAR, FAR, (v) => `${v}px 0px`, at.x);
  const y = scrub(el, "transform", -FAR, FAR, (v) => `translateY(${v}px)`, at.y);
  return {
    to: (p: { x: number; y: number }) => {
      x.set(p.x);
      y.set(p.y);
    },
    cancel: () => {
      x.cancel();
      y.cancel();
    },
  };
}

type State = "idle" | "hover" | "grab" | "text";

/**
 * Mini spinning record that follows the mouse. Over anything clickable a
 * tonearm swings onto it; it shrinks on press and throws a ring of sparks on
 * click. A trailing ring lags behind on a lerp.
 *
 * Fine pointers only (never mounted on touch); `pointer-events: none` on the
 * whole layer, and all motion comes from one rAF loop moving paused animations
 * (see scrub.ts; no React renders while moving). The native cursor comes back over
 * text fields, and whenever a touch/pen-less tap is detected.
 */
function VinylCursor() {
  const fine = useSyncExternalStore(subscribe, isFine, () => false);
  if (!fine) return null;
  // Portaled to <body> so no stacking context in the page can ever sit above it
  return createPortal(<CursorLayer />, document.body);
}

function CursorLayer() {
  const root = useRef<HTMLDivElement>(null);
  const dot = useRef<HTMLDivElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  const fx = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = root.current;
    if (!el || !dot.current || !ring.current) return;
    const html = document.documentElement;
    html.dataset.vinylCursor = "";

    const pos = { x: -100, y: -100 };
    const trail = { x: -100, y: -100 };
    const dotMover = mover(dot.current, pos);
    const ringMover = mover(ring.current, trail);
    let raf = 0;
    let cancelled = false;
    let visible = false;
    let state: State = "idle";

    const setState = (s: State) => {
      if (s === state) return;
      state = s;
      el.dataset.state = s;
    };
    const show = (on: boolean) => {
      if (on === visible) return;
      visible = on;
      if (on) el.removeAttribute("data-hidden");
      else el.setAttribute("data-hidden", "");
    };

    const loop = () => {
      raf = 0;
      if (cancelled) return;
      trail.x += (pos.x - trail.x) * 0.2;
      trail.y += (pos.y - trail.y) * 0.2;
      dotMover.to(pos);
      ringMover.to(trail);
      if (Math.abs(pos.x - trail.x) + Math.abs(pos.y - trail.y) > 0.3) raf = requestAnimationFrame(loop);
    };
    const kick = () => {
      if (!cancelled && !raf) raf = requestAnimationFrame(loop);
    };

    const classify = (t: EventTarget | null): State => {
      if (!(t instanceof Element)) return "idle";
      if (html.dataset.gesturing !== undefined || t.closest(GRAB)) return "grab";
      if (t.closest(TEXT)) return "text";
      if (t.closest(INTERACTIVE)) return "hover";
      return "idle";
    };

    const move = (e: PointerEvent) => {
      if (e.pointerType === "touch") {
        show(false); // hybrid laptop: a finger tap hides the vinyl until the mouse moves
        return;
      }
      if (!visible) {
        trail.x = e.clientX;
        trail.y = e.clientY;
      }
      pos.x = e.clientX;
      pos.y = e.clientY;
      show(true);
      kick();
    };
    const over = (e: PointerEvent) => {
      if (e.pointerType !== "touch") setState(classify(e.target));
    };
    const down = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      el.dataset.down = "";
      if (state !== "text") burst(e.clientX, e.clientY);
    };
    const up = () => {
      delete el.dataset.down;
    };
    const leave = (e: PointerEvent) => {
      if (!e.relatedTarget) show(false);
    };
    const blur = () => show(false);

    /** Ring + sparks thrown on click: WAAPI, transform/opacity only, self-removing */
    const burst = (x: number, y: number) => {
      const layer = fx.current;
      if (!layer) return;
      while (layer.childElementCount > 24) layer.firstElementChild?.remove();
      const ringEl = document.createElement("span");
      ringEl.className = "vc-burst";
      layer.appendChild(ringEl);
      ringEl
        .animate(
          [
            { transform: `translate3d(${x}px, ${y}px, 0) scale(0.4)`, opacity: 1 },
            { transform: `translate3d(${x}px, ${y}px, 0) scale(2.6)`, opacity: 0 },
          ],
          { duration: 460, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)", fill: "forwards" }
        )
        .finished.then(() => ringEl.remove(), () => ringEl.remove());
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * 360 + 15;
        const s = document.createElement("span");
        s.className = "vc-spark";
        layer.appendChild(s);
        s.animate(
          [
            { transform: `translate3d(${x}px, ${y}px, 0) rotate(${a}deg) translateY(-6px) scaleY(1)`, opacity: 1 },
            { transform: `translate3d(${x}px, ${y}px, 0) rotate(${a}deg) translateY(-26px) scaleY(0.3)`, opacity: 0 },
          ],
          { duration: 380, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)", fill: "forwards" }
        ).finished.then(() => s.remove(), () => s.remove());
      }
    };

    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerover", over, { passive: true });
    window.addEventListener("pointerdown", down, { passive: true });
    window.addEventListener("pointerup", up, { passive: true });
    window.addEventListener("pointercancel", up, { passive: true });
    document.addEventListener("pointerleave", leave);
    document.documentElement.addEventListener("pointerleave", leave);
    window.addEventListener("blur", blur);

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      raf = 0;
      dotMover.cancel();
      ringMover.cancel();
      delete html.dataset.vinylCursor;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerover", over);
      window.removeEventListener("pointerdown", down);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      document.removeEventListener("pointerleave", leave);
      document.documentElement.removeEventListener("pointerleave", leave);
      window.removeEventListener("blur", blur);
    };
  }, []);

  return (
    <div ref={root} className="vc" data-state="idle" data-hidden="" aria-hidden>
      <div ref={fx} />
      <div ref={ring} className="vc-pos">
        <span className="vc-ring" />
      </div>
      <div ref={dot} className="vc-pos">
        <span className="vc-body">
          <span className="vc-disc" />
          <svg className="vc-arm" viewBox="0 0 24 24" fill="none" aria-hidden>
            <circle cx="20" cy="3.5" r="2.6" fill="currentColor" />
            <path d="M20 3.5 L8 15" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
            <rect x="3" y="13.5" width="7" height="5" rx="1.2" transform="rotate(-45 6.5 16)" fill="var(--edge)" stroke="currentColor" strokeWidth="1.6" />
          </svg>
        </span>
      </div>
    </div>
  );
}

export default memo(VinylCursor);
