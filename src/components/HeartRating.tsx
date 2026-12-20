"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { Heart } from "lucide-react";
import { MAX_HEARTS } from "@/types/game";

interface Props {
  value: number | null;
  onChange: (v: number) => void;
  disabled?: boolean;
}

/** Tap (or hover-preview) 1..10 hearts */
export default function HeartRating({ value, onChange, disabled }: Props) {
  const [hover, setHover] = useState<number | null>(null);
  const shown = hover ?? value ?? 0;

  return (
    <div className="flex flex-col items-center gap-2">
      <div
        className="grid grid-cols-5 gap-1.5 sm:grid-cols-10 sm:gap-1"
        onMouseLeave={() => setHover(null)}
        role="radiogroup"
        aria-label="Rate from 1 to 10 hearts"
      >
        {Array.from({ length: MAX_HEARTS }, (_, i) => i + 1).map((n) => {
          const on = n <= shown;
          return (
            <motion.button
              key={n}
              type="button"
              role="radio"
              aria-checked={value === n}
              aria-label={`${n} heart${n === 1 ? "" : "s"}`}
              disabled={disabled}
              whileTap={{ scale: 1.35 }}
              onMouseEnter={() => !disabled && setHover(n)}
              onClick={() => onChange(n)}
              className="flex h-11 w-11 items-center justify-center rounded-full transition hover:bg-white/10 disabled:cursor-default sm:h-9 sm:w-9"
            >
              <Heart
                size={26}
                className={on ? "text-pink-500 drop-shadow-[0_0_6px_rgba(236,72,153,0.6)]" : "text-white/30"}
                fill={on ? "currentColor" : "none"}
              />
            </motion.button>
          );
        })}
      </div>
      <p className="h-5 text-sm font-semibold tabular-nums text-white/80">
        {shown ? `${shown} / ${MAX_HEARTS}` : "Tap to rate"}
      </p>
    </div>
  );
}
