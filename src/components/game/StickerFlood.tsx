"use client";

import { memo } from "react";

type Kind = "vinyl" | "star" | "note" | "notes" | "heart" | "bolt" | "burst" | "stamp";

interface Sticker {
  kind: Kind;
  /** viewport %, center point */
  x: number;
  y: number;
  /** px */
  size: number;
  rot: number;
  /** pop-in delay (ms) */
  delay: number;
  /** idle loop length (s) */
  float: number;
  label?: string;
  /** shown on phones too (the rest are desktop-only, where there are gutters) */
  mobile?: boolean;
}

/** Hand-placed along the edges so they frame the deck without sitting on it.
 *  Deterministic (no Math.random) so every render is identical. */
const STICKERS: Sticker[] = [
  { kind: "vinyl", x: 5, y: 22, size: 96, rot: 0, delay: 80, float: 9, mobile: true },
  { kind: "stamp", x: 9, y: 46, size: 92, rot: -12, delay: 200, float: 5.5, label: "B-SIDE" },
  { kind: "star", x: 4, y: 64, size: 58, rot: 10, delay: 320, float: 4.2 },
  { kind: "note", x: 10, y: 84, size: 62, rot: -8, delay: 420, float: 5 },
  { kind: "heart", x: 3, y: 94, size: 50, rot: 14, delay: 520, float: 3.8, mobile: true },
  { kind: "burst", x: 95, y: 14, size: 96, rot: 8, delay: 140, float: 6, label: "LIVE", mobile: true },
  { kind: "notes", x: 92, y: 36, size: 70, rot: 6, delay: 260, float: 4.6 },
  { kind: "vinyl", x: 96, y: 58, size: 74, rot: 0, delay: 380, float: 7 },
  { kind: "bolt", x: 90, y: 76, size: 56, rot: -14, delay: 480, float: 3.6 },
  { kind: "stamp", x: 95, y: 92, size: 88, rot: 10, delay: 580, float: 5.2, label: "AUX", mobile: true },
  { kind: "star", x: 22, y: 6, size: 40, rot: -6, delay: 640, float: 3.4 },
  { kind: "heart", x: 78, y: 5, size: 38, rot: -10, delay: 700, float: 4 },
];

const INK = "var(--ink)";
const EDGE = "var(--edge)";
const GLOW = "var(--glow)";
const SHADOW = "var(--shadow-ink)";

function Art({ kind, label }: { kind: Kind; label?: string }) {
  switch (kind) {
    case "vinyl":
      return (
        <svg viewBox="0 0 100 100">
          <circle cx="53" cy="53" r="46" fill={SHADOW} />
          <circle cx="50" cy="50" r="46" fill="#151312" stroke={INK} strokeWidth="3" />
          {[38, 31, 24].map((r) => (
            <circle key={r} cx="50" cy="50" r={r} fill="none" stroke="#2c2826" strokeWidth="2" />
          ))}
          <circle cx="50" cy="50" r="16" fill={EDGE} stroke="#000" strokeWidth="2" />
          <circle cx="50" cy="50" r="2.6" fill={GLOW} />
          <path d="M28 22 A34 34 0 0 1 50 16" stroke="rgba(255,255,255,.35)" strokeWidth="3" fill="none" strokeLinecap="round" />
        </svg>
      );
    case "star":
      return (
        <svg viewBox="0 0 100 100">
          <path transform="translate(4 4)" d="M50 4 61 37 96 38 68 59 78 93 50 73 22 93 32 59 4 38 39 37Z" fill={SHADOW} />
          <path d="M50 4 61 37 96 38 68 59 78 93 50 73 22 93 32 59 4 38 39 37Z" fill={GLOW} stroke={INK} strokeWidth="4" strokeLinejoin="round" />
        </svg>
      );
    case "note":
      return (
        <svg viewBox="0 0 100 100">
          <g transform="translate(4 4)" fill={SHADOW}>
            <ellipse cx="34" cy="76" rx="17" ry="13" transform="rotate(-20 34 76)" />
            <rect x="44" y="12" width="8" height="64" />
          </g>
          <ellipse cx="34" cy="76" rx="17" ry="13" transform="rotate(-20 34 76)" fill={EDGE} stroke={INK} strokeWidth="4" />
          <path d="M48 74 V12 c10 8 24 10 30 26" fill="none" stroke={INK} strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "notes":
      return (
        <svg viewBox="0 0 100 100">
          <path transform="translate(4 4)" d="M30 80 V24 L80 14 V70" fill="none" stroke={SHADOW} strokeWidth="8" />
          <path d="M30 80 V24 L80 14 V70" fill="none" stroke={INK} strokeWidth="7" strokeLinejoin="round" />
          <ellipse cx="20" cy="80" rx="13" ry="10" fill={GLOW} stroke={INK} strokeWidth="4" />
          <ellipse cx="70" cy="70" rx="13" ry="10" fill={EDGE} stroke={INK} strokeWidth="4" />
        </svg>
      );
    case "heart":
      return (
        <svg viewBox="0 0 100 100">
          <path transform="translate(4 4)" d="M50 88 C10 60 4 38 16 22 c12-14 30-8 34 8 c4-16 22-22 34-8 c12 16 6 38-34 66Z" fill={SHADOW} />
          <path d="M50 88 C10 60 4 38 16 22 c12-14 30-8 34 8 c4-16 22-22 34-8 c12 16 6 38-34 66Z" fill={EDGE} stroke={INK} strokeWidth="4" strokeLinejoin="round" />
          <path d="M26 32 c4-6 10-7 14-4" stroke="rgba(255,255,255,.6)" strokeWidth="4" fill="none" strokeLinecap="round" />
        </svg>
      );
    case "bolt":
      return (
        <svg viewBox="0 0 100 100">
          <path transform="translate(4 4)" d="M58 4 18 56 h26 l-8 40 46-56 H54Z" fill={SHADOW} />
          <path d="M58 4 18 56 h26 l-8 40 46-56 H54Z" fill={GLOW} stroke={INK} strokeWidth="4" strokeLinejoin="round" />
        </svg>
      );
    case "burst": {
      const pts = Array.from({ length: 24 }, (_, i) => {
        const r = i % 2 ? 36 : 48;
        const a = (i / 24) * Math.PI * 2;
        return `${(50 + Math.cos(a) * r).toFixed(1)},${(50 + Math.sin(a) * r).toFixed(1)}`;
      }).join(" ");
      return (
        <svg viewBox="0 0 100 100">
          <polygon points={pts} transform="translate(4 4)" fill={SHADOW} />
          <polygon points={pts} fill={EDGE} stroke={INK} strokeWidth="3" strokeLinejoin="round" />
          <text x="50" y="58" textAnchor="middle" fontFamily="var(--font-anton), Anton, Impact, sans-serif" fontSize="24" fill="var(--on-edge)" transform="skewX(-8) translate(8 0)">
            {label}
          </text>
        </svg>
      );
    }
    case "stamp":
      return (
        <svg viewBox="0 0 120 64">
          <rect x="7" y="9" width="110" height="52" rx="9" fill={SHADOW} />
          <rect x="3" y="5" width="110" height="52" rx="9" fill={GLOW} stroke={INK} strokeWidth="3.5" />
          <rect x="10" y="12" width="96" height="38" rx="5" fill="none" stroke={INK} strokeWidth="1.5" strokeDasharray="4 3" />
          <text x="58" y="42" textAnchor="middle" fontFamily="var(--font-anton), Anton, Impact, sans-serif" fontSize="26" letterSpacing="2" fill="#1d070b">
            {label}
          </text>
        </svg>
      );
  }
}

/**
 * Lobby background: stickers slap onto the edges of the screen one after the
 * other, then idle (float / wobble, the records spin). Fixed, behind the
 * content, never takes a pointer event, so it can't cover the room code,
 * players or buttons. Three layers per sticker so each transform has one owner.
 */
function StickerFlood() {
  return (
    <div className="sticker-flood" aria-hidden>
      {STICKERS.map((s, i) => (
        <div
          key={i}
          className={`sf-pos ${s.mobile ? "" : "hidden lg:block"}`}
          style={
            {
              left: `${s.x}%`,
              top: `${s.y}%`,
              "--s": `${s.size}px`,
              "--r": `${s.rot}deg`,
              "--d": `${s.delay}ms`,
              "--f": `${s.float}s`,
              opacity: s.mobile ? undefined : 0.95,
            } as React.CSSProperties
          }
        >
          <div className="sf-pop">
            <div className="sf-float" data-spin={s.kind === "vinyl" ? "" : undefined}>
              <Art kind={s.kind} label={s.label} />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

export default memo(StickerFlood);
