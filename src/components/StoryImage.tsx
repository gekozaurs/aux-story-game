"use client";

import { memo, useState } from "react";
import { motion } from "framer-motion";
import { displayUrls } from "@/lib/pinterest";

interface Props {
  /** As stored in the room: pins are shown at a lighter size (see displayUrls) */
  src: string;
  /** CSS filter for the photo (Clarendon, Noir, ...) */
  filter: string;
  /** The story on screen: load it first */
  priority?: boolean;
}

/**
 * The story photo. Use with key={src} so state resets for each new photo.
 * - Pinterest photos show at 1200px, then try the original, then 736px.
 * - Tall photos (height >= 1.1 x width) fill the 9:16 frame (object-cover).
 * - Landscape / square photos are shown whole (object-contain) on top of a
 *   blurred, zoomed copy of themselves, like Instagram does, instead of
 *   being cropped into a blurry slice.
 */
function StoryImage({ src, filter, priority = true }: Props) {
  /** How many of the URLs have failed */
  const [tried, setTried] = useState(0);
  const [shape, setShape] = useState<"portrait" | "wide" | null>(null);

  const url = displayUrls(src).at(tried);
  if (!url) return <div className="absolute inset-0 bg-neutral-800" />;

  const onError = () => {
    setShape(null);
    setTried(tried + 1);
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
