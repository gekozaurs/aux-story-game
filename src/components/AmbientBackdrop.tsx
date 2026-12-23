"use client";

import { memo } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { displayUrl } from "@/lib/pinterest";

/**
 * Desktop-only blurred glow of the current story photo behind the layout.
 * One fixed layer, opacity cross-fade only (GPU-composited), hidden on phones
 * where the story already fills the screen.
 */
function AmbientBackdrop({ url }: { url: string | null }) {
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 hidden overflow-hidden md:block">
      <AnimatePresence>
        {url && (
          <motion.div
            key={url}
            initial={{ opacity: 0 }}
            animate={{ opacity: 0.35 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
            className="absolute inset-[-10%] bg-cover bg-center blur-3xl saturate-150"
            style={{ backgroundImage: `url("${displayUrl(url).replace(/"/g, "%22")}")`, willChange: "opacity" }}
          />
        )}
      </AnimatePresence>
      <div className="absolute inset-0 bg-gradient-to-b from-transparent via-[var(--bg)]/40 to-[var(--bg)]" />
    </div>
  );
}

export default memo(AmbientBackdrop);
