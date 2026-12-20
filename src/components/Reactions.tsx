"use client";

import { AnimatePresence, motion } from "framer-motion";
import { REACTIONS, type Reaction } from "@/types/game";
import type { Burst } from "@/hooks/useReactions";

/** Emoji drifting up over the story. Put inside the story frame. */
export function FloatingReactions({ bursts }: { bursts: Burst[] }) {
  return (
    <div className="pointer-events-none absolute inset-0 z-30 overflow-hidden">
      <AnimatePresence>
        {bursts.map((b) => (
          <motion.span
            key={b.id}
            initial={{ y: 0, x: 0, opacity: 0, scale: 0.6 }}
            animate={{
              y: -420,
              x: b.drift,
              opacity: [0, 1, 1, 0],
              scale: [0.6, 1.25, 1, 0.9],
            }}
            exit={{ opacity: 0 }}
            transition={{ duration: 2.5, ease: "easeOut" }}
            className="absolute bottom-16 text-4xl drop-shadow-lg"
            style={{ left: `${b.x * 100}%` }}
          >
            {b.emoji}
          </motion.span>
        ))}
      </AnimatePresence>
    </div>
  );
}

/** The tap-to-react bar */
export function ReactionBar({ onReact }: { onReact: (e: Reaction) => void }) {
  return (
    <div className="glass flex items-center justify-around gap-1 rounded-full px-2 py-1.5">
      {REACTIONS.map((e) => (
        <motion.button
          key={e}
          whileTap={{ scale: 1.4 }}
          onClick={() => onReact(e)}
          aria-label={`React ${e}`}
          className="rounded-full px-2 py-1 text-2xl transition hover:bg-white/10"
        >
          {e}
        </motion.button>
      ))}
    </div>
  );
}
