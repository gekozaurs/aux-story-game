"use client";

import { memo, useEffect, useRef } from "react";
import { scrub } from "@/lib/scrub";

/**
 * Subtle pointer-driven 3D tilt + specular sheen for the story card.
 *
 * Layers: .tilt (perspective, listens) > .tilt-layer (rotateX/Y, from rAF
 * through paused animations, see scrub.ts) > the card. The sheen is one fixed
 * gradient that moves and scales, so nothing repaints. Mouse/pen hover only: touch never
 * tilts. The moment a button is pressed inside (sticker drag, pinch, resize,
 * a tap), the card snaps flat *before* the card's own handler measures its
 * rect (capture phase), and stays flat until release, so sticker gestures map
 * 1:1 and never fight the tilt.
 */
function TiltCard({
  children,
  max = 6,
  className = "",
}: {
  children: React.ReactNode;
  /** Max tilt in degrees */
  max?: number;
  className?: string;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const glare = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const w = wrap.current!;
    const l = layer.current!;
    const g = glare.current!;
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;

    const cur = { x: 0, y: 0 };
    const target = { x: 0, y: 0 };
    let held = false;
    let raf = 0;

    const rotX = scrub(l, "rotate", -max * 2, max * 2, (v) => `x ${v}deg`, 0);
    const rotY = scrub(l, "transform", -max * 2, max * 2, (v) => `rotateY(${v}deg)`, 0);
    // In card sizes from its center. Y is applied inside the scale (see shine).
    const glareX = scrub(g, "translate", -1, 1, (v) => `${v * 100}% 0%`, 0);
    const glareScale = scrub(g, "scale", 0, 2, (v) => `${v}`, 1);
    const glareY = scrub(g, "transform", -2, 2, (v) => `translateY(${v * 100}%)`, 0);

    const write = () => {
      rotX.set(cur.x);
      rotY.set(cur.y);
    };
    /** Light at nx, ny (0..1), reaching as far as the card's farthest corner */
    const shine = (nx: number, ny: number, w: number, h: number) => {
      const s = Math.hypot(Math.max(nx, 1 - nx) * w, Math.max(ny, 1 - ny) * h) / Math.hypot(w, h);
      glareX.set(nx - 0.5);
      glareScale.set(s);
      glareY.set((ny - 0.5) / s);
    };
    const loop = () => {
      raf = 0;
      cur.x += (target.x - cur.x) * 0.14;
      cur.y += (target.y - cur.y) * 0.14;
      write();
      if (Math.abs(target.x - cur.x) + Math.abs(target.y - cur.y) > 0.01) raf = requestAnimationFrame(loop);
    };
    const kick = () => {
      if (!raf) raf = requestAnimationFrame(loop);
    };

    const move = (e: PointerEvent) => {
      if (e.pointerType === "touch" || held || e.buttons) return;
      const r = w.getBoundingClientRect();
      const nx = (e.clientX - r.left) / r.width; // 0..1
      const ny = (e.clientY - r.top) / r.height;
      target.y = (nx - 0.5) * 2 * max;
      target.x = -(ny - 0.5) * 2 * max * 0.75;
      shine(nx, ny, r.width, r.height);
      w.dataset.hot = "";
      kick();
    };
    const leave = () => {
      target.x = target.y = 0;
      delete w.dataset.hot;
      kick();
    };
    const down = () => {
      held = true;
      cancelAnimationFrame(raf);
      raf = 0;
      cur.x = cur.y = target.x = target.y = 0;
      write(); // flat before the card reads getBoundingClientRect
      delete w.dataset.hot;
    };
    const up = () => {
      held = false;
    };

    w.addEventListener("pointermove", move, { passive: true });
    w.addEventListener("pointerleave", leave);
    w.addEventListener("pointerdown", down, { capture: true, passive: true });
    window.addEventListener("pointerup", up, { passive: true });
    window.addEventListener("pointercancel", up, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      w.removeEventListener("pointermove", move);
      w.removeEventListener("pointerleave", leave);
      w.removeEventListener("pointerdown", down, { capture: true });
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      for (const s of [rotX, rotY, glareX, glareScale, glareY]) s.cancel();
    };
  }, [max]);

  return (
    <div ref={wrap} className={`tilt ${className}`}>
      <div ref={layer} className="tilt-layer">
        {children}
        <div className="tilt-sheen" aria-hidden>
          <div ref={glare} className="tilt-glare" />
        </div>
      </div>
    </div>
  );
}

export default memo(TiltCard);
