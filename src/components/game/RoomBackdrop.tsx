"use client";

import { memo } from "react";
import { TITLE_BPM } from "@/components/title/TitleBits";

/**
 * Living halftone behind every room screen: an ink dot plate drifting one way
 * with a soft kick every other beat (title BPM), and a spot-color plate
 * drifting the other way. Pure CSS on two composited layers.
 */
function HalftoneBackdrop() {
  return (
    <div
      aria-hidden
      className="room-halftone"
      style={{ "--beat2": `${(60 / TITLE_BPM) * 2}s` } as React.CSSProperties}
    >
      <i className="ht-edge" />
      <i className="ht-ink" />
    </div>
  );
}

export default memo(HalftoneBackdrop);
