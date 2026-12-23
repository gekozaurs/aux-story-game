/** Any length works: progress is set as a fraction of it */
const SPAN = 10_000;

export interface Scrubber {
  /** Show the value at `v` (held at the ends of the range) */
  set: (v: number) => void;
  cancel: () => void;
}

/**
 * Drives one CSS property by hand through a paused Web Animation running
 * linearly from `css(min)` to `css(max)`.
 *
 * For anything that follows the pointer: in Chrome, writing `style.transform`
 * every frame rebuilds the layer list of the whole page, while moving an
 * animation that already exists only updates that one layer. Reads such as
 * getBoundingClientRect() see the new value right away, same as with a style.
 *
 * An element can have one scrubber per property, so split X and Y over
 * `translate` / `rotate` / `scale` and `transform` (applied in that order).
 */
export function scrub(
  el: HTMLElement,
  prop: "translate" | "rotate" | "scale" | "transform",
  min: number,
  max: number,
  css: (v: number) => string,
  start: number
): Scrubber {
  const anim = el.animate({ [prop]: [css(min), css(max)] }, { duration: SPAN, fill: "both" });
  anim.pause();
  const set = (v: number) => {
    const at = (v - min) / (max - min);
    anim.currentTime = Math.min(1, Math.max(0, at)) * SPAN;
  };
  set(start);
  return { set, cancel: () => anim.cancel() };
}
