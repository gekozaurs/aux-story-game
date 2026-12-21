import { useSyncExternalStore } from "react";

const noop = () => () => {};
/** false during SSR and hydration, true after: safe gate for createPortal */
export function useMounted() {
  return useSyncExternalStore(noop, () => true, () => false);
}
