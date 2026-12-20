"use client";

import { forwardRef, memo, useEffect, useRef, useState, type ButtonHTMLAttributes, type RefObject } from "react";

/* ------------------------------------------------------------------ */
/* Magnetic pull (desktop only)                                        */
/* ------------------------------------------------------------------ */

/**
 * Pulls the element a few px toward the cursor while hovered. It writes the
 * CSS `translate` property (not `transform`), so the button's own hover-lift
 * and press-sink transforms compose with it instead of being overwritten.
 * The CSS transition on `translate` gives the spring-like follow and return.
 */
export function useMagnetic<T extends HTMLElement>(ref: RefObject<T | null>, px = 8) {
  useEffect(() => {
    const el = ref.current;
    if (!el || !window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    const move = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      const nx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
      const ny = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
      el.style.translate = `${(nx * px).toFixed(1)}px ${(ny * px * 0.6).toFixed(1)}px`;
    };
    const leave = () => {
      el.style.translate = "";
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", leave);
    return () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerleave", leave);
      el.style.translate = "";
    };
  }, [ref, px]);
}

type ArcadeProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" };

/** Arcade key: hard offset depth, hover lift + skew pop, press collapses the shadow. */
export const ArcadeButton = memo(
  forwardRef<HTMLButtonElement, ArcadeProps>(function ArcadeButton(
    { variant = "primary", className = "", type = "button", ...rest },
    outer
  ) {
    const inner = useRef<HTMLButtonElement | null>(null);
    useMagnetic(inner);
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
        className={`arcade-btn ${variant === "primary" ? "arcade-primary" : "arcade-secondary"} ${className}`}
      />
    );
  })
);

/** A magnetic wrapper for things that aren't ArcadeButtons (the theme toggle). */
export function Magnetic({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useMagnetic(ref, 6);
  return (
    <span ref={ref} className={`magnetic inline-flex ${className}`}>
      {children}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Shake (invalid input)                                               */
/* ------------------------------------------------------------------ */

/** Horizontal "nope" shake. WAAPI on transform only; a new shake cancels the last. */
export function shake(el: HTMLElement | null) {
  if (!el) return;
  el.getAnimations().forEach((a) => a.id === "shake" && a.cancel());
  const anim = el.animate(
    [
      { transform: "translateX(0)" },
      { transform: "translateX(-10px)" },
      { transform: "translateX(9px)" },
      { transform: "translateX(-6px)" },
      { transform: "translateX(4px)" },
      { transform: "translateX(-2px)" },
      { transform: "translateX(0)" },
    ],
    { duration: 420, easing: "cubic-bezier(0.36, 0.07, 0.19, 0.97)" }
  );
  anim.id = "shake";
}

/* ------------------------------------------------------------------ */
/* Room code slots                                                     */
/* ------------------------------------------------------------------ */

type SlotsProps = {
  value: string;
  length: number;
  onChange: (v: string) => void;
  onEscape?: () => void;
  autoFocus?: boolean;
};

/**
 * One real <input> (keyboard, paste, autofill, screen readers) laid over five
 * printed slots. Each character mounts with a pop; the next empty slot shows
 * a blinking caret while focused.
 */
export const CodeSlots = memo(
  forwardRef<HTMLInputElement, SlotsProps>(function CodeSlots({ value, length, onChange, onEscape, autoFocus }, ref) {
    const [focused, setFocused] = useState(false);
    const caret = Math.min(value.length, length - 1);
    return (
      <div className="relative">
        <input
          ref={ref}
          id="room-code"
          name="room-code"
          aria-label="Room code"
          autoComplete="off"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          autoFocus={autoFocus}
          enterKeyHint="go"
          maxLength={length}
          value={value}
          onChange={(e) => onChange(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, length))}
          onKeyDown={(e) => {
            if (e.key === "Escape") onEscape?.();
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          className="code-input"
        />
        <div aria-hidden className="grid gap-2" style={{ gridTemplateColumns: `repeat(${length}, minmax(0, 1fr))` }}>
          {Array.from({ length }, (_, i) => {
            const ch = value[i];
            return (
              <span
                key={i}
                className="code-slot"
                data-filled={ch ? "true" : undefined}
                data-caret={focused && i === caret ? "true" : undefined}
                data-bar={focused && i === caret && value.length < length ? "true" : undefined}
              >
                {/* key = char + slot: a new character remounts, which replays the pop */}
                {ch ? (
                  <b key={ch + i} className="code-char">
                    {ch}
                  </b>
                ) : null}
              </span>
            );
          })}
        </div>
      </div>
    );
  })
);

/* ------------------------------------------------------------------ */
/* BPM equalizer behind the title                                      */
/* ------------------------------------------------------------------ */

export const TITLE_BPM = 112;
const BARS = 30;
/** Deterministic pattern (no Math.random: server and client render the same bars) */
const BAR_STYLE = Array.from({ length: BARS }, (_, i) => {
  const shape = Math.abs(Math.sin(i * 1.7 + 0.4)) * 0.7 + Math.abs(Math.sin(i * 0.31)) * 0.3;
  return {
    "--h": `${Math.round(28 + shape * 72)}%`,
    "--lo": (0.12 + Math.abs(Math.cos(i * 2.3)) * 0.2).toFixed(2),
    // Half the bars hit on every beat, the rest every other beat
    "--beats": i % 3 === 0 ? 2 : 1,
    "--d": `${((i * 7) % 4) * 0.25}`,
  } as React.CSSProperties;
});

export const EqBars = memo(function EqBars() {
  return (
    <div className="title-eq" aria-hidden style={{ "--beat": `${60 / TITLE_BPM}s` } as React.CSSProperties}>
      {BAR_STYLE.map((s, i) => (
        <span key={i} style={s} />
      ))}
    </div>
  );
});
