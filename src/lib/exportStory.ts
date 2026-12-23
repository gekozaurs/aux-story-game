"use client";

import { originalUrl } from "./pinterest";

const PIXEL_RATIO = 2;
/** Wait this long for a host to answer, then this long for the whole file */
const RESPONSE_MS = 12_000;
const DOWNLOAD_MS = 60_000;
/** Wait this long for the card's own images to appear */
const SETTLE_MS = 8_000;

/** WebKit misplaces box shadows inside a captured element: better none than a stray block */
const IN_WEBKIT = typeof navigator !== "undefined" && /AppleWebKit(?!.*Chrom)/.test(navigator.userAgent);

/** The game moved on to another story before this one could be captured */
export class StoryChangedError extends Error {}

async function fetchMedia(url: string, kind: "image" | "audio", signal?: AbortSignal): Promise<Blob> {
  // Our own controller (AbortSignal.any is missing on older iPadOS)
  const abort = new AbortController();
  const stop = () => abort.abort();
  signal?.throwIfAborted();
  signal?.addEventListener("abort", stop, { once: true });
  let timer = setTimeout(() => abort.abort(), RESPONSE_MS);
  try {
    const res = await fetch(url, { credentials: "omit", signal: abort.signal });
    if (!res.ok) throw new Error(`Request for the ${kind} failed (${res.status})`);
    clearTimeout(timer);
    timer = setTimeout(() => abort.abort(), DOWNLOAD_MS);
    const blob = await res.blob();
    if (!blob.type.startsWith(`${kind}/`)) throw new Error(`Not an ${kind} file`);
    return blob;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
  }
}

/** Straight from its host when that allows CORS, else through our own proxy (known hosts only) */
export function loadMedia(url: string, kind: "image" | "audio", signal?: AbortSignal): Promise<Blob> {
  return fetchMedia(url, kind, signal).catch(() =>
    fetchMedia(`/api/images/proxy?url=${encodeURIComponent(url)}`, kind, signal)
  );
}

/** Shrinks photos far bigger than the frame: browsers cap how large the
 *  rendered SVG (all images inlined) may be, and drop it silently past that. */
async function fitToFrame(blob: Blob, w: number, h: number): Promise<Blob> {
  const bitmap = await createImageBitmap(blob);
  const scale = Math.max(w / bitmap.width, h / bitmap.height); // still covers the frame
  if (scale >= 1) {
    bitmap.close();
    return blob;
  }
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const type = blob.type === "image/jpeg" ? "image/jpeg" : "image/webp"; // webp keeps transparency
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b ?? blob), type, 0.92));
}

function toDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/**
 * An image as a data URL, so it can never taint the canvas. Pins are on screen
 * at a lighter size: save the original, or the one shown if that can't be had.
 */
async function inlineImage(url: string, w: number, h: number): Promise<string> {
  const load = async (u: string) => fitToFrame(await loadMedia(u, "image"), w, h);
  const full = originalUrl(url);
  return toDataUrl(await (full === url ? load(url) : load(full).catch(() => load(url))));
}

const kept = (n: Node) => !(n instanceof Element && n.closest("[data-export-ignore]"));

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Waits until the card holds still: every image loaded and visible (one that
 * fails swaps in another URL and fades in again), one-shot entrances over.
 * Throws when a photo or cover never gets there.
 */
export async function settle(node: HTMLElement) {
  void import("modern-screenshot"); // needed next: load it meanwhile
  const deadline = performance.now() + SETTLE_MS;
  let before = "";
  while (node.isConnected) {
    const images = [...node.querySelectorAll("img")].filter((img) => kept(img) && img.getAttribute("src"));
    const opacities = images.map((img) => getComputedStyle(img).opacity);
    const now = images.map((img, i) => `${img.currentSrc} ${opacities[i]}`).join("|");
    const loaded = images.every((img, i) => img.complete && img.naturalWidth > 0 && opacities[i] !== "0");
    const moving = node.getAnimations({ subtree: true }).some((a) => {
      const target = (a.effect as KeyframeEffect | null)?.target;
      // The song's progress bar never rests while it plays
      if (target instanceof HTMLElement && target.dataset.exportPart === "bar") return false;
      return a.playState === "running" && a.effect?.getComputedTiming().endTime !== Infinity && target && kept(target);
    });
    if (loaded && !moving && now === before) return;
    if (performance.now() > deadline) {
      if (loaded) return; // only a decoration is still moving
      throw new Error("The story's images didn't load");
    }
    before = now;
    await sleep(80);
  }
  throw new StoryChangedError();
}

/**
 * Draws one element at `scale` times its size. Elements marked
 * data-export-ignore (controls, reactions, prompts) are left out.
 * Throws rather than leaving an image out.
 */
export async function drawNode(
  node: HTMLElement,
  scale: number,
  style: Partial<CSSStyleDeclaration> = {}
): Promise<HTMLCanvasElement> {
  const { createContext, domToCanvas } = await import("modern-screenshot");
  const width = node.clientWidth;
  const height = node.clientHeight;
  if (!node.isConnected || !width) throw new StoryChangedError();

  // The card is copied first and its images are fetched after, so a slow image
  // can't outlive the card. The renderer swallows image errors: keep them here.
  const inlined = new Map<string, Promise<string>>();
  const failures: unknown[] = [];
  const context = await createContext(node, {
    autoDestruct: true,
    scale,
    // A song without artwork has an <img> with no source: nothing to fetch
    filter: (n) => kept(n) && !(n instanceof HTMLImageElement && !n.getAttribute("src")),
    width,
    height,
    style: { boxShadow: "none", margin: "0", ...style },
    timeout: DOWNLOAD_MS * 2,
    onCloneEachNode: (copy) => {
      if (!(copy instanceof HTMLElement)) return;
      if (copy.tagName === "P") copy.style.margin = "0"; // Firefox brings back the default one
      if (IN_WEBKIT) copy.style.boxShadow = "none";
    },
    onCloneNode: () => {
      if (!node.isConnected) failures.push(new StoryChangedError());
    },
    fetchFn: async (url) => {
      let image = inlined.get(url);
      if (!image) {
        image = inlineImage(url, width * scale, height * scale);
        inlined.set(url, image);
      }
      try {
        return await image;
      } catch (e) {
        failures.push(e);
        throw e;
      }
    },
  });
  // Safari and Firefox may draw before the embedded font is ready: draw once more
  context.drawImageCount++;
  const canvas = await domToCanvas(context);
  if (failures.length) throw failures[0];

  // The browser doesn't report giving up on the drawing: it leaves it empty
  const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
  if (!data.some((value, i) => i % 4 === 3 && value > 0)) throw new Error("The browser drew an empty image");
  return canvas;
}

/** The whole story card (photo + filter + sticker + type), once it holds still */
export function drawCard(card: HTMLElement, scale: number): Promise<HTMLCanvasElement> {
  // Full-bleed 9:16: the frame's border and rounded corners belong to the page,
  // and Chrome misplaces the content by the border width when they're kept
  return drawNode(card, scale, { border: "0", borderRadius: "0" });
}

export function toPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't encode the PNG"))), "image/png")
  );
}

/** The story on screen as a PNG */
export async function renderStory(card: HTMLElement): Promise<Blob> {
  await settle(card);
  return toPng(await drawCard(card, PIXEL_RATIO));
}

/** aux-story-ABCDE-never-gonna-give-you-up.mp4 (keeps non-Latin titles readable) */
export function storyFileName(roomCode: string, title: string, ext: "mp4" | "png") {
  const slug = title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "") // Latin accents only: other scripts' marks change the word
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, "-")
    .slice(0, 60)
    .replace(/^-+|-+$/g, "");
  return `aux-story-${roomCode}-${slug || "story"}.${ext}`;
}

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  // Safari reads the blob after the click returns
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
