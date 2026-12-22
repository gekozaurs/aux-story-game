"use client";

import { memo, useState } from "react";
import type { Phase } from "@/types/game";

function labelOf(phase: Phase, round: number, rounds: number): [string, string] {
  switch (phase) {
    case "LOBBY":
      return ["Back in the lobby", "New game loading"];
    case "SUBMISSION":
      return [`Round ${round}`, `of ${rounds} · pick the song`];
    case "VOTING":
      return ["Focus rating", "Everyone rates together"];
    case "ROUND_RESULTS":
      return ["Round complete", `${round} of ${rounds} down`];
    case "GAME_OVER":
      return ["The big reveal", "Final standings"];
  }
}

/**
 * Spot-color band that sweeps across the screen whenever the phase (or round)
 * changes, carrying the name of what's next. Never on first load (you just
 * arrived through the title wipe), never blocks input (pointer-events: none),
 * and CSS keyframes only: a newer change simply remounts it.
 */
function PhaseWipe({ phase, round, rounds }: { phase: Phase; round: number; rounds: number }) {
  const key = `${phase}-${round}`;
  const [prev, setPrev] = useState(key);
  const [wipe, setWipe] = useState<{ id: number; title: string; sub: string } | null>(null);

  if (prev !== key) {
    setPrev(key);
    const [title, sub] = labelOf(phase, round, rounds);
    setWipe((w) => ({ id: (w?.id ?? 0) + 1, title, sub }));
  }

  if (!wipe) return null;
  return (
    <div key={wipe.id} className="phase-wipe" aria-hidden>
      <div className="phase-wipe-band" onAnimationEnd={() => setWipe(null)} />
      <div className="phase-wipe-text">
        <p className="display text-[clamp(48px,11vw,128px)] leading-none">{wipe.title}</p>
        <p className="kicker mt-3 text-[0.8125rem]">{wipe.sub}</p>
      </div>
    </div>
  );
}

export default memo(PhaseWipe);
