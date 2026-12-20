"use client";

import { memo, useEffect, useRef } from "react";

/** Motor speed: one turn every 5.5s, like the old CSS spin */
const MOTOR = 360 / 5.5;
const MAX_FLING = 2600; // deg/s
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
/** Shortest signed difference between two angles, in -180..180 */
const delta = (a: number) => ((a + 540) % 360) - 180;

/**
 * The big record on the title screen. Grab it and scratch: the disc follows the
 * pointer's angle 1:1 while held, keeps the flick velocity on release, then the
 * "motor" eases it back to 33⅓. On desktop the whole deck leans toward the
 * mouse (parallax + tilt).
 *
 * Everything runs in one rAF loop writing `transform` on two elements
 * (rotation on the disc, parallax/tilt on its wrapper), so nothing re-renders
 * and the CSS layers never fight over the same transform.
 */
function ScratchRecord() {
  const deckRef = useRef<HTMLDivElement>(null);
  const discRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const deck = deckRef.current;
    const disc = discRef.current;
    if (!deck || !disc) return;
    const fine = window.matchMedia("(hover: hover) and (pointer: fine)").matches;

    let angle = 0;
    let vel = MOTOR;
    let raf = 0;
    let last = performance.now();
    // Scratch state
    let held: number | null = null; // pointerId
    let grabAngle = 0;
    let lastT = 0;
    let dragVel = 0;
    // Parallax state (-0.5..0.5 of the viewport)
    let tx = 0;
    let ty = 0;
    let px = 0;
    let py = 0;

    const pointerAngle = (e: PointerEvent) => {
      const r = disc.getBoundingClientRect();
      return (Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180) / Math.PI;
    };

    const onDown = (e: PointerEvent) => {
      if (held !== null || (e.pointerType === "mouse" && e.button !== 0)) return;
      held = e.pointerId;
      disc.setPointerCapture(e.pointerId);
      grabAngle = pointerAngle(e);
      lastT = e.timeStamp;
      dragVel = 0;
      vel = 0; // a hand on the record stops it dead
      disc.dataset.scratching = "true";
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerId !== held) return;
      const a = pointerAngle(e);
      const d = delta(a - grabAngle);
      grabAngle = a;
      angle += d;
      const dt = Math.max(1, e.timeStamp - lastT);
      lastT = e.timeStamp;
      // Smoothed instantaneous velocity, so a flick keeps its speed on release
      dragVel = dragVel * 0.5 + ((d / dt) * 1000) * 0.5;
    };
    const onUp = (e: PointerEvent) => {
      if (e.pointerId !== held) return;
      held = null;
      // Released after holding still: no fling
      vel = e.timeStamp - lastT > 90 ? 0 : clamp(dragVel, -MAX_FLING, MAX_FLING);
      delete disc.dataset.scratching;
    };
    const onParallax = (e: PointerEvent) => {
      tx = e.clientX / window.innerWidth - 0.5;
      ty = e.clientY / window.innerHeight - 0.5;
    };

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (held === null) {
        // Motor pulls the platter back to speed (critically damped, no overshoot)
        vel += (MOTOR - vel) * (1 - Math.exp(-dt * 1.8));
        angle += vel * dt;
      }
      angle %= 360;
      disc.style.transform = `rotate(${angle.toFixed(2)}deg)`;
      if (fine) {
        const k = 1 - Math.exp(-dt * 5);
        px += (tx - px) * k;
        py += (ty - py) * k;
        deck.style.transform = `translate3d(${(-px * 22).toFixed(2)}px, ${(-py * 22).toFixed(2)}px, 0) rotateX(${(py * -10).toFixed(2)}deg) rotateY(${(px * 10).toFixed(2)}deg)`;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    disc.addEventListener("pointerdown", onDown);
    disc.addEventListener("pointermove", onMove);
    disc.addEventListener("pointerup", onUp);
    disc.addEventListener("pointercancel", onUp);
    disc.addEventListener("lostpointercapture", onUp);
    if (fine) window.addEventListener("pointermove", onParallax, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      disc.removeEventListener("pointerdown", onDown);
      disc.removeEventListener("pointermove", onMove);
      disc.removeEventListener("pointerup", onUp);
      disc.removeEventListener("pointercancel", onUp);
      disc.removeEventListener("lostpointercapture", onUp);
      window.removeEventListener("pointermove", onParallax);
    };
  }, []);

  return (
    <div className="game-record" aria-hidden>
      <div ref={deckRef} className="game-record-deck">
        <div ref={discRef} className="game-record-disc">
          <span className="game-record-label">
            Aux
            <br />
            Stories
          </span>
        </div>
        {/* Static sheen: the light stays put, so the spin (and the scratch) reads */}
        <div className="game-record-sheen" />
      </div>
      <span className="game-record-hint">Scratch me</span>
    </div>
  );
}

export default memo(ScratchRecord);
