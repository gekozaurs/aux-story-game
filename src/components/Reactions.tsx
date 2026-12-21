"use client";

import { memo, useCallback } from "react";
import { REACTIONS, type Reaction } from "@/types/game";

/**
 * Layer the floating emoji are drawn into (by useReactions, imperatively).
 * Put inside the story frame. It never re-renders.
 */
export const FloatingReactions = memo(function FloatingReactions({
  layerRef,
}: {
  layerRef: React.RefObject<HTMLDivElement | null>;
}) {
  // During a story swap the outgoing and incoming cards both hold a layer for a
  // moment. Only clear the shared ref if it still points at THIS layer, so the
  // exiting card unmounting doesn't detach the new one.
  const attach = useCallback(
    (el: HTMLDivElement | null) => {
      if (!el) return;
      layerRef.current = el;
      return () => {
        if (layerRef.current === el) layerRef.current = null;
      };
    },
    [layerRef]
  );
  return (
    <div
      ref={attach}
      aria-hidden
      className="pointer-events-none absolute inset-0 z-30 overflow-hidden [contain:strict]"
    />
  );
});

/** The tap-to-react bar. Press feedback is pure CSS (:active), so taps never wait. */
export const ReactionBar = memo(function ReactionBar({
  onReact,
}: {
  onReact: (e: Reaction) => void;
}) {
  return (
    <div className="flex items-center justify-around gap-1 rounded-full border border-line bg-surface px-2 py-1">
      {REACTIONS.map((e) => (
        <button
          key={e}
          data-nopress
          onClick={() => onReact(e)}
          aria-label={`React ${e}`}
          className="flex h-11 w-11 items-center justify-center rounded-full text-2xl transition-transform duration-150 ease-out hover:bg-white/[0.06] active:scale-[1.3] active:duration-75"
        >
          {e}
        </button>
      ))}
    </div>
  );
});
