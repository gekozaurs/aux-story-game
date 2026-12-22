"use client";

import { memo } from "react";
import MusicSticker from "./MusicSticker";
import StoryImage from "./StoryImage";
import { DESIGN_W } from "./StoryCard";
import { useRemScale } from "@/hooks/useRemScale";
import { filterCss, lookOf, stickerHome, type Submission } from "@/types/game";

/**
 * A still, miniature copy of a submitted story: same photo, filter, sticker
 * preset, position, size and rotation as in playback, just smaller.
 * No audio, no header, no gestures. Lazy-loads its photo.
 */
function StoryThumb({ sub, width }: { sub: Submission; /** px at a 16px root (grows with it on big monitors) */ width: number }) {
  const look = lookOf(sub);
  const home = stickerHome(look.sticker);
  const x = look.x ?? home.x;
  const y = look.y ?? home.y;
  const unit = (width * useRemScale()) / DESIGN_W;

  return (
    <div
      className="immersive relative aspect-[9/16] shrink-0 overflow-hidden rounded-2xl bg-neutral-900 text-white ring-1 ring-white/10"
      style={{ width: `${width / 16}rem` }}
    >
      {sub.image_url ? (
        <StoryImage key={sub.image_url} src={sub.image_url} filter={filterCss(look.filter)} priority={false} />
      ) : (
        <div className="absolute inset-0 bg-neutral-800" />
      )}
      {look.sticker !== "none" && (
        <div
          aria-hidden
          className="design-units pointer-events-none absolute"
          style={{
            left: `${x}%`,
            top: `${y}%`,
            width: DESIGN_W,
            transform: `translate(-50%, -50%) rotate(${look.rotation}deg) scale(${unit * look.scale})`,
          }}
        >
          <div className="flex w-full justify-center">
            <MusicSticker
              track={{ title: sub.title, artist: sub.artist, thumbnail: sub.thumbnail }}
              playing={false}
              elapsed={0}
              snippetSec={15}
              variant={look.sticker}
            />
          </div>
        </div>
      )}
    </div>
  );
}

export default memo(StoryThumb);
