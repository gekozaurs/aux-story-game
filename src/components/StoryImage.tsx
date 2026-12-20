"use client";

import { memo, useState } from "react";
import { motion } from "framer-motion";
import { pinFallback } from "@/lib/pinterest";

interface Props {
  src: string;
  /** CSS filter for the photo (Clarendon, Noir, ...) */
  filter: string;
  /** The story on screen: load it first */
  priority?: boolean;
}

/**
 * The story photo. Use with key={src} so state resets for each new photo.
 * - Pinterest /originals/ that fail fall back to the 736px version.
 * - Tall photos (height >= 1.1 x width) fill the 9:16 frame (object-cover).
 * - Landscape / square photos are shown whole (object-contain) on top of a
 *   blurred, zoomed copy of themselves, like Instagram does, instead of
 *   being cropped into a blurry slice.
 */
function StoryImage({ src, filter, priority = true }: Props) {
  const [url, setUrl] = useState(src);
  const [failed, setFailed] = useState(false);
  const [shape, setShape] = useState<"portrait" | "wide" | null>(null);

  if (failed) return <div className="absolute inset-0 bg-neutral-800" />;

  const onError = () => {
    const alt = pinFallback(url);
    if (alt && alt !== url) {
      setShape(null);
      setUrl(alt);
    } else {
      setFailed(true);
    }
  };

  const common = {
    src: url,
    draggable: false,
    decoding: "async" as const,
    loading: priority ? ("eager" as const) : ("lazy" as const),
  };
  const wide = shape === "wide";

  return (
    <div className="absolute inset-0" style={{ filter }}>
      {wide && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          {...common}
          alt=""
          aria-hidden
          className="absolute inset-0 h-full w-full scale-125 object-cover opacity-70 blur-2xl"
        />
      )}
      <motion.img
        {...common}
        alt=""
        fetchPriority={priority ? "high" : "auto"}
        initial={{ opacity: 0, scale: 1.04 }}
        animate={shape ? { opacity: 1, scale: 1 } : { opacity: 0, scale: 1.04 }}
        transition={{ duration: 0.45 }}
        onLoad={(e) => {
          const img = e.currentTarget;
          const tall = img.naturalHeight >= img.naturalWidth * 1.1;
          setShape(tall ? "portrait" : "wide");
        }}
        onError={onError}
        className={`absolute inset-0 h-full w-full ${
          wide ? "object-contain" : "object-cover"
        }`}
      />
    </div>
  );
}

export default memo(StoryImage);
