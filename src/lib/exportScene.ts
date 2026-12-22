"use client";

import { drawCard, drawNode, settle } from "./exportStory";
import { fmtTime } from "./utils";

/** The size Reels, TikTok and Shorts expect */
export const WIDTH = 1080;
export const HEIGHT = 1920;

export interface Scene {
  frame: HTMLCanvasElement;
  /**
   * Redraws `frame` at `sec` seconds into a clip of `duration`; `done` goes
   * from 0 (first frame) to 1 (last). Missing when nothing on the card moves.
   */
  paint?: (sec: number, done: number, duration: number) => void;
}

type Layer = (ctx: CanvasRenderingContext2D, sec: number, done: number, duration: number) => void;
type Box = { x: number; y: number; w: number; h: number };

const part = (root: HTMLElement, name: string) => root.querySelector<HTMLElement>(`[data-export-part="${name}"]`);

/** Video pixels per CSS pixel of the card, and where the card lands (a sliver is cropped to reach 9:16) */
function fit({ clientWidth, clientHeight }: HTMLElement) {
  const scale = Math.max(WIDTH / clientWidth, HEIGHT / clientHeight);
  const w = clientWidth * scale;
  const h = clientHeight * scale;
  return { scale, x: (WIDTH - w) / 2, y: (HEIGHT - h) / 2, w, h };
}

/**
 * An untilted, motionless copy of the card, off screen. Its layout can be
 * measured exactly, its parts hidden one by one, and the game can move on to
 * the next story without pulling it away.
 */
function freeze(card: HTMLElement) {
  const copy = card.cloneNode(true) as HTMLElement;
  for (const el of copy.querySelectorAll("[data-export-ignore]")) el.remove();
  for (const el of copy.querySelectorAll<HTMLElement | SVGElement>("*")) {
    el.style.animation = "none";
    el.style.transition = "none";
  }
  Object.assign(copy.style, { width: `${card.clientWidth}px`, height: `${card.clientHeight}px`, border: "0", margin: "0" });
  const host = document.createElement("div");
  host.inert = true;
  Object.assign(host.style, { position: "fixed", top: "0", left: "-10000px" });
  host.append(copy);
  document.body.append(host);
  return { copy, host };
}

/** The record turns at the speed of its CSS animation; its shadow stays put */
async function discLayer(disc: HTMLElement, box: Box, turnSec: number): Promise<Layer> {
  const image = await drawNode(disc, box.w / disc.clientWidth);
  disc.style.background = "none";
  disc.replaceChildren();
  return (ctx, sec) => {
    ctx.translate(box.x + box.w / 2, box.y + box.h / 2);
    ctx.rotate((sec / turnSec) * 2 * Math.PI);
    ctx.drawImage(image, -box.w / 2, -box.h / 2, box.w, box.h);
  };
}

function barLayer(bar: HTMLElement, track: Box): Layer {
  const color = getComputedStyle(bar).backgroundColor;
  bar.style.visibility = "hidden";
  return (ctx, _sec, done) => {
    ctx.beginPath();
    ctx.roundRect(track.x, track.y, track.w, track.h, track.h / 2);
    ctx.clip(); // the track's own rounded ends
    ctx.beginPath();
    ctx.roundRect(track.x, track.y, track.w * done, track.h, track.h / 2);
    ctx.fillStyle = color;
    ctx.fill();
  };
}

/** Every "-0:15" label the clip needs, drawn once by the browser so the type matches the card */
async function timeLayer(label: HTMLElement, box: Box, snippetSec: number): Promise<Layer> {
  const count = Math.ceil(snippetSec) + 1;
  const row = label.clientHeight;
  const width = label.clientWidth + 1; // it rounds
  const sheet = label.cloneNode() as HTMLElement;
  Object.assign(sheet.style, { position: "absolute", left: "0", top: "0", width: `${width}px` });
  for (let sec = 0; sec < count; sec++) {
    const line = document.createElement("span");
    Object.assign(line.style, { display: "block", height: `${row}px`, whiteSpace: "nowrap" });
    line.textContent = `-${fmtTime(sec)}`;
    sheet.append(line);
  }
  label.after(sheet);
  const image = await drawNode(sheet, box.h / row, { position: "static" });
  sheet.remove();
  label.style.visibility = "hidden";
  const h = image.height / count;
  return (ctx, sec, _done, duration) => {
    const left = Math.min(count - 1, Math.round(duration - sec));
    ctx.drawImage(image, 0, left * h, image.width, h, box.x, box.y, image.width, h);
  };
}

/**
 * Before CSS zoom was standardised, browsers reported the box of an element
 * inside a zoomed one in its own, unzoomed pixels. Returns the factor that
 * turns such a box into real pixels (1 in current browsers).
 */
function zoomFix(host: HTMLElement, zoom: number) {
  const outer = document.createElement("div");
  const inner = document.createElement("div");
  outer.style.zoom = "2";
  inner.style.width = "10px";
  outer.append(inner);
  host.append(outer);
  const legacy = inner.getBoundingClientRect().width < 15;
  outer.remove();
  return legacy ? zoom : 1;
}

/** Captures the card once, split into a still picture and the few parts that move */
export async function captureScene(card: HTMLElement, snippetSec: number): Promise<Scene> {
  await settle(card);
  const frame = document.createElement("canvas");
  frame.width = WIDTH;
  frame.height = HEIGHT;
  const ctx = frame.getContext("2d")!;
  const { scale, x, y, w, h } = fit(card);
  // Sized here, not by the canvas: that one is rounded down
  const drawBase = (base: HTMLCanvasElement) => ctx.drawImage(base, x, y, w, h);

  const spinning = part(card, "disc");
  if (!spinning && !part(card, "bar")) {
    drawBase(await drawCard(card, scale));
    return { frame };
  }

  const turnSec = spinning ? parseFloat(getComputedStyle(spinning).animationDuration) : 0;
  const { copy, host } = freeze(card);
  try {
    await Promise.all([...copy.querySelectorAll("img")].map((img) => img.decode().catch(() => {})));

    const origin = copy.getBoundingClientRect();
    const place = (r: DOMRect) => ({ x: x + (r.left - origin.left) * scale, y: y + (r.top - origin.top) * scale });
    const sticker = part(copy, "sticker")!;
    const zoomed = sticker.firstElementChild!;
    const fix = zoomFix(host, parseFloat(getComputedStyle(zoomed).zoom) || 1);

    // Measure with the sticker upright, relative to the point it turns around;
    // its rotation is applied to the canvas instead
    const { transform } = sticker.style;
    const turn = new DOMMatrix(getComputedStyle(sticker).transform);
    sticker.style.transform = "none";
    const pivot = sticker.getBoundingClientRect();
    const measure = (el: HTMLElement): Box => {
      const r = el.getBoundingClientRect();
      return {
        x: (r.left * fix - pivot.left) * scale,
        y: (r.top * fix - pivot.top) * scale,
        w: r.width * fix * scale,
        h: r.height * fix * scale,
      };
    };
    const layers: Layer[] = [];
    const disc = part(copy, "disc");
    const bar = part(copy, "bar");
    const time = part(copy, "time");
    if (disc) layers.push(await discLayer(disc, measure(disc), turnSec));
    if (time) layers.push(await timeLayer(time, measure(time), snippetSec));
    if (bar) layers.push(barLayer(bar, measure(bar.parentElement!)));
    sticker.style.transform = transform;

    // The name header sits above the sticker: when they meet, it goes back on
    // top of what moves instead of into the still picture
    const header = part(copy, "header")!;
    const headerBox = header.getBoundingClientRect();
    let over: HTMLCanvasElement | null = null;
    if ((disc ?? bar)!.getBoundingClientRect().top * fix < headerBox.bottom) {
      over = await drawNode(header, scale, { position: "static" });
      header.style.visibility = "hidden";
    }
    const base = await drawCard(copy, scale);

    const at = place(pivot);
    const headerAt = place(headerBox);
    return {
      frame,
      paint: (sec, done, duration) => {
        drawBase(base);
        for (const layer of layers) {
          ctx.save();
          ctx.translate(at.x, at.y);
          ctx.transform(turn.a, turn.b, turn.c, turn.d, 0, 0);
          layer(ctx, sec, done, duration);
          ctx.restore();
        }
        if (over) ctx.drawImage(over, headerAt.x, headerAt.y);
      },
    };
  } finally {
    host.remove();
  }
}
