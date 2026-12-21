"use client";

import { memo, useEffect, useRef } from "react";

/**
 * Subtle pointer-driven 3D tilt + specular sheen for the story card.
 *
 * Layers: .tilt (perspective, listens) > .tilt-layer (rotateX/Y, written from
 * rAF with no CSS transition) > the card. Mouse/pen hover only: touch never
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
  const sheen = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const w = wrap.current!;
    const l = layer.current!;
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;

    const cur = { x: 0, y: 0 };
    const target = { x: 0, y: 0 };
    let held = false;
    let raf = 0;

    const write = () => {
      l.style.transform =
        Math.abs(cur.x) + Math.abs(cur.y) < 0.01 ? "" : `rotateX(${cur.x.toFixed(2)}deg) rotateY(${cur.y.toFixed(2)}deg)`;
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
      sheen.current?.style.setProperty("--sx", `${(nx * 100).toFixed(1)}%`);
      sheen.current?.style.setProperty("--sy", `${(ny * 100).toFixed(1)}%`);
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
      l.style.transform = "";
    };
  }, [max]);

  return (
    <div ref={wrap} className={`tilt ${className}`}>
      <div ref={layer} className="tilt-layer">
        {children}
        <div ref={sheen} className="tilt-sheen" aria-hidden />
      </div>
    </div>
  );
}

export default memo(TiltCard);
