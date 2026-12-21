"use client";

import { forwardRef, memo, useRef, type ButtonHTMLAttributes } from "react";
import { useMagnetic } from "@/components/title/TitleBits";

/** Release "snap": a quick overshoot on the independent `scale` property, so it
 *  composes with the CSS press sink (`transform`) and magnetic pull (`translate`). */
export function snap(el: HTMLElement | null) {
  if (!el) return;
  el.getAnimations().forEach((a) => a.id === "snap" && a.cancel());
  const a = el.animate([{ scale: "0.95" }, { scale: "1.04" }, { scale: "1" }], {
    duration: 320,
    easing: "cubic-bezier(0.34, 1.56, 0.64, 1)",
  });
  a.id = "snap";
}

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  /** Pull strength in px (desktop only) */
  pull?: number;
};

/**
 * Primary call to action in the room: the `.btn-primary` arcade key plus a
 * magnetic pull toward the cursor and a springy snap on release.
 */
const MagneticButton = forwardRef<HTMLButtonElement, Props>(function MagneticButton(
  { pull = 10, className = "", onClick, type = "button", ...rest },
  outer
) {
  const inner = useRef<HTMLButtonElement | null>(null);
  useMagnetic(inner, pull);
  return (
    <button
      {...rest}
      type={type}
      data-nopress
      ref={(el) => {
        inner.current = el;
        if (typeof outer === "function") outer(el);
        else if (outer) outer.current = el;
      }}
      onClick={(e) => {
        snap(e.currentTarget);
        onClick?.(e);
      }}
      className={`btn-primary ${className}`}
    />
  );
});

export default memo(MagneticButton);
