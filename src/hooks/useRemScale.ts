"use client";

import { useSyncExternalStore } from "react";

function subscribe(cb: () => void) {
  window.addEventListener("resize", cb);
  return () => window.removeEventListener("resize", cb);
}

const read = () => parseFloat(getComputedStyle(document.documentElement).fontSize) / 16 || 1;

/**
 * Root font size / 16: 1 normally, larger on big monitors (see the fluid root
 * in globals.css). For the few sizes that have to be computed in JS.
 */
export function useRemScale() {
  return useSyncExternalStore(subscribe, read, () => 1);
}
