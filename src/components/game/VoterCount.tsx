"use client";

import { memo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, Users } from "lucide-react";

/** More pips than this just read as noise on a phone; the number says it all */
const MAX_PIPS = 10;

/**
 * Live "3 / 5 voted" badge for the story in focus.
 *
 * Pure display: the caller passes how many *currently eligible* players have
 * rated and how many are eligible (same rule as the host automation). Pips are
 * filled left-to-right, never per player, so it never says who voted or how.
 * A new vote pops the number and sends a glow ring off the badge; a count that
 * drops (someone left, next story) just updates quietly.
 */
function VoterCount({ voted, eligible }: { voted: number; eligible: number }) {
  const total = Math.max(0, eligible);
  const count = Math.min(Math.max(0, voted), total);
  const allIn = total > 0 && count === total;

  // Count increments only, tracked during render (no effect, compiler-safe)
  const [seen, setSeen] = useState({ count, bumps: 0 });
  if (seen.count !== count) {
    setSeen({ count, bumps: count > seen.count ? seen.bumps + 1 : seen.bumps });
  }

  if (total === 0) {
    return (
      <div
        className="stamp stamp-ink px-2.5 py-1.5 text-sm"
        style={{ transform: "skewX(-6deg)" }}
        role="status"
      >
        <Users size={14} aria-hidden /> No voters · skipping soon
      </div>
    );
  }

  return (
    // Skew lives on this wrapper; motion transforms stay on the children
    <div className="relative" style={{ transform: "skewX(-6deg)" }}>
      <AnimatePresence initial={false}>
        {seen.bumps > 0 && (
          <motion.span
            key={seen.bumps}
            aria-hidden
            initial={{ opacity: 0.9, scale: 1 }}
            animate={{ opacity: 0, scale: 1.35 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.6, ease: [0.2, 0.8, 0.2, 1] }}
            className="pointer-events-none absolute inset-0 rounded-[10px] border-[3px] border-glow"
          />
        )}
      </AnimatePresence>
      <motion.div
        animate={{ scale: allIn ? 1.04 : 1 }}
        transition={{ type: "spring", bounce: 0.5, duration: 0.45 }}
        className={`relative flex items-center gap-2.5 rounded-[10px] border-2 border-ink px-3 py-1.5 shadow-[3px_3px_0_var(--shadow-ink)] transition-colors duration-300 ${
          allIn ? "bg-glow text-[#1d070b]" : "bg-edge text-on-edge"
        }`}
        role="status"
        aria-label={`${count} of ${total} voted`}
      >
        {allIn ? (
          <Check size={16} strokeWidth={3} aria-hidden />
        ) : (
          <Users size={16} strokeWidth={2.5} aria-hidden />
        )}
        <span className="flex items-baseline gap-1 font-display text-xl leading-none tabular-nums" aria-hidden>
          <span className="relative inline-grid overflow-hidden">
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.span
                key={count}
                initial={{ y: "90%", scale: 1.5, opacity: 0 }}
                animate={{ y: 0, scale: 1, opacity: 1 }}
                exit={{ y: "-90%", opacity: 0 }}
                transition={{ type: "spring", bounce: 0.5, duration: 0.45 }}
                className="inline-block"
              >
                {count}
              </motion.span>
            </AnimatePresence>
          </span>
          <span className="opacity-60">/ {total}</span>
        </span>
        <span className="kicker leading-none" aria-hidden>
          {allIn ? "All in" : "voted"}
        </span>
        {total <= MAX_PIPS && (
          <span className="hidden items-center gap-1 sm:flex" aria-hidden>
            {Array.from({ length: total }, (_, i) => (
              <span
                key={i}
                className={`h-2.5 w-2.5 rounded-full border-2 border-current transition-colors duration-300 ${
                  i < count ? "bg-current" : "bg-transparent opacity-50"
                }`}
              />
            ))}
          </span>
        )}
      </motion.div>
    </div>
  );
}

export default memo(VoterCount);
