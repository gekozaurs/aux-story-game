"use client";

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { animate, motion, useMotionValue } from "framer-motion";
import { ChevronLeft, ChevronRight, Crown, Heart, Play } from "lucide-react";
import type { Player } from "@/types/game";
import type { StoryScore } from "@/lib/stats";
import { initials } from "@/lib/utils";
import { useRemScale } from "@/hooks/useRemScale";
import StoryThumb from "./StoryThumb";

interface RoundWin {
  round: number;
  winners: StoryScore[];
  /** Nobody rated anything this round */
  unrated: boolean;
}

/** Highest total hearts per round. Ties are all kept as co-winners. */
function winnersByRound(stories: StoryScore[]): RoundWin[] {
  const rounds = new Map<number, StoryScore[]>();
  for (const s of stories) rounds.set(s.sub.round, [...(rounds.get(s.sub.round) ?? []), s]);
  return [...rounds.entries()]
    .sort(([a], [b]) => a - b)
    .map(([round, list]) => {
      const top = Math.max(...list.map((s) => s.total));
      return {
        round,
        winners: list.filter((s) => s.total === top),
        unrated: list.every((s) => s.ratings.length === 0),
      };
    });
}

const GAP = 12;
/** Bounce only after a swipe (the user threw it); buttons/keys settle with none */
const SWIPE_SPRING = { type: "spring", bounce: 0.15, duration: 0.5 } as const;
const PRESS_SPRING = { type: "spring", bounce: 0, duration: 0.4 } as const;

function Avatar({ p }: { p: Player | undefined }) {
  return (
    <div
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
      style={{ background: p?.color ?? "#555" }}
      aria-hidden
    >
      {initials(p?.name ?? "?")}
    </div>
  );
}

interface Props {
  stories: StoryScore[];
  /** Load this story into the big player below */
  onWatch: (submissionId: string) => void;
}

/**
 * Instagram-style swipeable carousel: the best story of every round.
 * Drag/swipe on touch (1:1 tracking, spring with release velocity), arrow
 * buttons on mouse devices, dots and arrow keys everywhere.
 */
function RoundWinners({ stories, onWatch }: Props) {
  const slides = useMemo(() => winnersByRound(stories), [stories]);
  const n = slides.length;

  const wrapRef = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  const rem = useRemScale();
  const [index, setIndex] = useState(0);
  const x = useMotionValue(0);
  const dragged = useRef(false);

  // Measure the viewport (slides are sized from it)
  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const baseW = Math.min(Math.max((w / rem) * 0.84, 0), 380); // px at a 16px root
  const slideW = baseW * rem;
  const step = slideW + GAP;
  const offset = (w - slideW) / 2; // center the active slide, peek its neighbours
  const target = useCallback((i: number) => offset - i * step, [offset, step]);

  // On resize, jump (no animation) so the active slide stays centered
  useEffect(() => {
    if (w > 0) x.set(target(index));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the geometry changes
  }, [w]);

  const go = useCallback(
    (i: number, transition: typeof SWIPE_SPRING | typeof PRESS_SPRING = PRESS_SPRING, velocity = 0) => {
      const next = Math.min(n - 1, Math.max(0, i));
      setIndex(next); // state changes on the input, the animation only shows it
      // animate() starts from wherever x is right now, keeping its velocity: interruptible
      animate(x, target(next), { ...transition, velocity });
    },
    [n, target, x]
  );

  if (n === 0) return null;

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      go(index + 1);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      go(index - 1);
    }
  };

  return (
    <section className="w-full max-w-3xl uw:max-w-5xl" aria-labelledby="round-winners-title">
      <div className="mb-3 flex items-baseline justify-between px-1">
        <h3
          id="round-winners-title"
          className="display display-skew text-2xl text-white"
        >
          Best of each round
        </h3>
        {n > 1 && (
          <span className="text-xs tabular-nums text-white/45">
            {index + 1} / {n}
          </span>
        )}
      </div>

      <div
        ref={wrapRef}
        role="region"
        aria-roledescription="carousel"
        aria-label="Highest-rated story of each round"
        tabIndex={0}
        onKeyDown={onKey}
        className="group relative overflow-hidden rounded-3xl pt-1 pb-2"
      >
        <motion.div
          className="flex"
          style={{ x, gap: GAP, touchAction: "pan-y" }}
          drag={n > 1 ? "x" : false}
          dragConstraints={{ left: target(n - 1), right: target(0) }}
          dragElastic={0.2}
          dragMomentum={false}
          onDragStart={() => {
            dragged.current = true;
          }}
          onDragEnd={(_, info) => {
            // Where the swipe was heading (distance OR a quick flick), one slide at a time
            const projected = x.get() + info.velocity.x * 0.2;
            const aimed = Math.round((offset - projected) / step);
            const next = Math.min(index + 1, Math.max(index - 1, aimed));
            go(next, SWIPE_SPRING, info.velocity.x);
            // Let the click that ends a drag through as "not a tap"
            requestAnimationFrame(() => {
              dragged.current = false;
            });
          }}
        >
          {slides.map((s, i) => (
            <Slide
              key={s.round}
              slide={s}
              width={baseW}
              active={i === index}
              position={`${i + 1} of ${n}`}
              onFocusSlide={() => {
                if (!dragged.current) go(i);
              }}
              onWatch={(id) => {
                if (!dragged.current) onWatch(id);
              }}
            />
          ))}
        </motion.div>

        {/* Prev / next: only on mouse/trackpad devices, touch users swipe */}
        {n > 1 && (
          <>
            <button
              onClick={() => go(index - 1)}
              disabled={index === 0}
              aria-label="Previous round"
              className="absolute top-1/2 left-2 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border-2 border-ink bg-surface text-white shadow-[0_3px_0_var(--shadow-ink)] active:shadow-none disabled:pointer-events-none disabled:opacity-0 [@media(pointer:fine)]:flex"
            >
              <ChevronLeft size={20} aria-hidden />
            </button>
            <button
              onClick={() => go(index + 1)}
              disabled={index === n - 1}
              aria-label="Next round"
              className="absolute top-1/2 right-2 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border-2 border-ink bg-surface text-white shadow-[0_3px_0_var(--shadow-ink)] active:shadow-none disabled:pointer-events-none disabled:opacity-0 [@media(pointer:fine)]:flex"
            >
              <ChevronRight size={20} aria-hidden />
            </button>
          </>
        )}
      </div>

      {n > 1 && (
        <div className="mt-1 flex justify-center">
          {slides.map((s, i) => (
            <button
              key={s.round}
              onClick={() => go(i)}
              aria-label={`Round ${s.round}`}
              aria-current={i === index ? "true" : undefined}
              className="px-1.5 py-[18px]"
            >
              <span
                className={`block h-2 w-5 rounded-full transition-[transform,background-color] duration-200 ease-out ${
                  i === index ? "scale-x-100 bg-edge" : "scale-x-[0.4] bg-white/25"
                }`}
              />
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

const Slide = memo(function Slide({
  slide,
  width,
  active,
  position,
  onFocusSlide,
  onWatch,
}: {
  slide: RoundWin;
  /** px at a 16px root */
  width: number;
  active: boolean;
  position: string;
  onFocusSlide: () => void;
  onWatch: (submissionId: string) => void;
}) {
  const { round, winners, unrated } = slide;
  const tie = winners.length > 1 && !unrated;
  const shown = winners.slice(0, 3);
  const thumbW = shown.length === 1 ? Math.min(width * 0.5, 170) : Math.min(width * 0.34, 118);

  return (
    <motion.div
      role="group"
      aria-roledescription="slide"
      aria-label={`Round ${round}, ${position}`}
      // Neighbours sit back a little; opacity + scale only (compositor)
      animate={{ opacity: active ? 1 : 0.45, scale: active ? 1 : 0.94 }}
      transition={{ type: "spring", bounce: 0, duration: 0.35 }}
      className="glass relative flex shrink-0 flex-col gap-4 rounded-3xl p-4"
      style={{ width: `${width / 16}rem` }}
    >
      {/* Off-center slides: one tap target that brings them to the middle */}
      {!active && (
        <button
          data-nopress
          onClick={onFocusSlide}
          aria-label={`Show round ${round}`}
          className="absolute inset-0 z-10 rounded-3xl"
        />
      )}

      <div inert={!active} className="flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <span className="stamp">
            Round {round}
          </span>
          {tie ? (
            <span className="stamp stamp-ink">
              {winners.length}-way tie
            </span>
          ) : unrated ? (
            <span className="text-xs text-white/45">No ratings</span>
          ) : (
            <Crown size={18} className="text-yellow-300" aria-label="Round winner" />
          )}
        </div>

        {/* Thumbnails: one big, or a small fan for co-winners */}
        <div className="flex h-[min(52vw,18.875rem)] items-center justify-center">
          {shown.map((s, i) => (
            <div
              key={s.sub.id}
              className="shrink-0"
              style={{
                marginLeft: i === 0 ? 0 : `${(-thumbW * 0.18) / 16}rem`,
                transform:
                  shown.length > 1 ? `rotate(${(i - (shown.length - 1) / 2) * 5}deg)` : undefined,
                zIndex: shown.length - Math.abs(i - (shown.length - 1) / 2),
              }}
            >
              <StoryThumb sub={s.sub} width={thumbW} />
            </div>
          ))}
          {winners.length > 3 && (
            <span className="ml-2 rounded-full bg-surface-2 px-2 py-1 text-xs font-semibold tabular-nums">
              +{winners.length - 3}
            </span>
          )}
        </div>

        <ul className="flex flex-col gap-1.5">
          {winners.map((s) => (
            <li key={s.sub.id}>
              <button
                onClick={() => onWatch(s.sub.id)}
                className="flex w-full items-center gap-3 rounded-2xl bg-white/[0.04] p-2.5 text-left hover:bg-white/[0.08]"
              >
                <Avatar p={s.owner} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{s.owner?.name ?? "Player"}</p>
                  <p className="truncate text-xs text-white/60" title={`${s.sub.title} · ${s.sub.artist}`}>
                    {s.sub.title} · {s.sub.artist}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="flex items-center justify-end gap-1 text-base font-bold tabular-nums">
                    <Heart size={13} className="text-pink-400" fill="currentColor" aria-hidden />
                    {s.total}
                  </p>
                  <p className="text-[0.6875rem] tabular-nums text-white/50">
                    {s.avg === null ? "unrated" : `avg ${s.avg.toFixed(1)}`}
                  </p>
                </div>
                <Play size={14} className="shrink-0 text-white/40" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      </div>
    </motion.div>
  );
});

export default memo(RoundWinners);
