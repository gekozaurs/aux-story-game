"use client";

import { MotionConfig } from "framer-motion";
import { Toaster } from "sonner";
import { useTheme } from "@/lib/theme";

/** App-wide: theme-aware toasts. Motion always runs (reducedMotion="never").
 *  Default UI spring is critically damped (no overshoot); bounce is reserved
 *  for things the user throws (the round-winners carousel after a swipe). */
export default function Providers({ children }: { children: React.ReactNode }) {
  const theme = useTheme();
  return (
    <MotionConfig reducedMotion="never" transition={{ type: "spring", bounce: 0, duration: 0.35 }}>
      {children}
      <Toaster
        theme={theme}
        position="top-center"
        offset={16}
        mobileOffset={12}
        visibleToasts={3}
        toastOptions={{
          duration: 2600,
          classNames: {
            toast:
              "!rounded-2xl !border-2 !border-ink !bg-surface !text-ink !shadow-[4px_4px_0_var(--shadow-ink)] !font-sans",
            title: "!font-semibold",
            description: "!text-ink/65",
            success: "[&_[data-icon]]:!text-emerald-500",
            error: "[&_[data-icon]]:!text-red-500",
            warning: "[&_[data-icon]]:!text-amber-500",
            info: "[&_[data-icon]]:!text-edge",
          },
        }}
      />
    </MotionConfig>
  );
}
