"use client";

import { memo } from "react";
import { Moon, Sun } from "lucide-react";
import { setTheme, useTheme } from "@/lib/theme";

/**
 * Sun/moon toggle. Both icons stay mounted and swap with a CSS transition on
 * transform + opacity, so rapid clicks reverse mid-flight from where the icon
 * is (nothing mounts, queues or stacks).
 */
function ThemeToggle({ className = "" }: { className?: string }) {
  const theme = useTheme();
  const next = theme === "dark" ? "light" : "dark";
  const icon = "absolute transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)]";
  return (
    <button
      onClick={() => setTheme(next)}
      aria-label={`Switch to ${next} mode`}
      title={`Switch to ${next} mode`}
      className={`relative flex h-9 w-9 items-center justify-center overflow-hidden rounded-full border border-line bg-surface text-ink/80 hover:text-ink ${className}`}
    >
      <Moon
        size={16}
        aria-hidden
        className={`${icon} ${theme === "dark" ? "translate-y-0 rotate-0 opacity-100" : "-translate-y-3 rotate-45 opacity-0"}`}
      />
      <Sun
        size={16}
        aria-hidden
        className={`${icon} ${theme === "light" ? "translate-y-0 rotate-0 opacity-100" : "translate-y-3 -rotate-45 opacity-0"}`}
      />
    </button>
  );
}

export default memo(ThemeToggle);
