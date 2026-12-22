"use client";

import { memo } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, Crown } from "lucide-react";
import type { Player } from "@/types/game";
import { initials } from "@/lib/utils";

/**
 * Who's done (locked in / rated): a row of avatar pucks. Finishing slams a
 * check stamp onto your puck and lifts it; pending pucks breathe with a
 * dashed ring. Joining/leaving pops in/out with layout animation.
 */
function ReadyDeck({
  players,
  doneIds,
  hostId,
  meId,
  label,
}: {
  players: Player[];
  doneIds: Set<string>;
  hostId: string;
  meId: string;
  label: string;
}) {
  const shown = players.filter((p) => p.active || doneIds.has(p.id));
  const done = shown.filter((p) => doneIds.has(p.id)).length;
  const pct = shown.length ? done / shown.length : 0;

  return (
    <section className="chip rounded-2xl p-3" aria-label={label}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <span className="kicker text-white/60">{label}</span>
        <span className="display text-xl tabular-nums">
          {done}
          <span className="text-white/40">/{shown.length}</span>
        </span>
      </div>
      {/* Progress bar: scaleX only */}
      <div className="mb-3 h-2 overflow-hidden rounded-full border-2 border-ink bg-surface-2">
        <div
          className="h-full origin-left bg-edge transition-transform duration-500 ease-[cubic-bezier(0.2,0.8,0.2,1)]"
          style={{ transform: `scaleX(${pct})` }}
        />
      </div>
      <ul className="flex flex-wrap gap-2.5">
        <AnimatePresence initial={false}>
          {shown.map((p) => {
            const ok = doneIds.has(p.id);
            return (
              <motion.li
                key={p.id}
                layout
                initial={{ opacity: 0, scale: 0.4, rotate: -20 }}
                animate={{ opacity: 1, scale: 1, rotate: 0, y: ok ? -3 : 0 }}
                exit={{ opacity: 0, scale: 0.4 }}
                transition={{ type: "spring", bounce: 0.45, duration: 0.5 }}
                className="relative flex w-12 flex-col items-center gap-1"
                title={`${p.name}${ok ? " · done" : " · waiting"}`}
              >
                <div
                  className={`on-color flex h-11 w-11 items-center justify-center rounded-full border-2 text-sm font-bold text-white ${
                    ok ? "border-ink shadow-[2px_2px_0_var(--shadow-ink)]" : "border-dashed border-white/40 opacity-60"
                  }`}
                  style={{ background: p.color }}
                >
                  {initials(p.name)}
                </div>
                {ok && (
                  <span className="stamp-slam absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full border-2 border-ink bg-glow text-[#1d070b]">
                    <Check size={11} strokeWidth={3.5} aria-hidden />
                  </span>
                )}
                {p.id === hostId && (
                  <Crown size={12} className="absolute -left-1 -top-1 text-yellow-300" aria-label="Host" />
                )}
                <span className="w-full truncate text-center text-[0.625rem] font-semibold">
                  {p.id === meId ? "You" : p.name}
                </span>
              </motion.li>
            );
          })}
        </AnimatePresence>
      </ul>
    </section>
  );
}

export default memo(ReadyDeck);
