"use client";

// Vinyl halftone title scene: the record-sleeve art that used to be the intro
// preloader, now the permanent backdrop of the title screen. The page is
// printed in two inks: a giant record hangs off the left edge (the top, in
// portrait) with a name on its label and text running round its rim, and a
// halftone starburst throbs in time with the BPM behind the menu. Grab the
// record to scratch it; the plates slip out of register while you do.
//
// Layout lives in CSS (globals.css, "Title scene"): the record element is sized
// and placed by the --t-* custom properties on .title-screen, mirroring the old
// vhpLayout (landscape: record on the left, centre at max(5vw, .07u), radius .8u;
// portrait: record hung from the top, centre at 50vw). The WebGL plate measures
// that element (and the burst target) and draws the ink to match, so the DOM
// is right at first paint and nothing depends on JS for layout.
//
// Layers, each owning one transform (never animated by CSS while dragging):
//   .vhs-record (position, CSS) > .vhs-par (pointer parallax, rAF `translate`)
//   > svg (rotation, rAF `rotate`, on its own layer: drawn once, then only spun).
// The drag target (.vhs-hit) is a circle on the position layer; the scene root
// itself takes no pointer events, so the menu above it is always clickable.
//
// Motion always runs (product decision): no reduced-motion branch.

import * as React from "react";
import { scratchStart, scratchStop, scratchUpdate } from "@/lib/sfx";

export type VinylPreset = "rhythm" | "newsprint";

interface Palette {
  paper: string;
  ink: string;
  spark: string;
}

/** Shader inks per preset. The DOM side (--t-* in globals.css) uses the same hexes. */
const PRESETS: Record<VinylPreset, Palette> = {
  rhythm: { paper: "#f2687c", ink: "#1d070b", spark: "#ffffff" },
  newsprint: { paper: "#ebe5d8", ink: "#151311", spark: "#fff7e6" },
};

/** Label radius / vinyl radius */
const INNER = 0.76;
/** Spindle hole radius / vinyl radius */
const HOLE = 0.045;
/** Ink prints in from the spindle on load */
const INTRO_MS = 1300;
/** 33⅓ RPM in deg/s */
const MOTOR = 33.333 * 6;
/** The pale groove (needle) walks in and back out over this period */
const NEEDLE_MS = 48000;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Beat envelope in [0, 1]: a hard hit on every beat that decays before the next. */
function beatAt(ms: number, bpm: number) {
  const b = Math.max(30, Math.min(240, bpm || 120));
  const phase = ((ms / 60000) * b) % 1;
  return Math.exp(-phase * 5.5);
}

/** Shortest signed difference between two angles in radians. */
function angleDelta(a: number, b: number) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** #rgb / #rrggbb to 0–1 floats. Anything else falls back so the art never goes black. */
function rgb(c: string, fallback: number[]) {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec((c || "").trim());
  if (!m) return fallback;
  const h = m[1].length === 3 ? m[1].replace(/./g, (x) => x + x) : m[1];
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
}

const VERT = "attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}";

// Field of ink coverage across the page, sampled once per halftone cell and
// turned into dots on a 45° screen. Three samples, nudged apart, print the red
// and blue plates slightly off register, as a cheap press would.
const FRAG = [
  "precision highp float;",
  "uniform vec2 uRes;uniform float uTime,uCell,uU,uIntro,uBeat,uEnergy,uNeedle,uScratch,uHole,uPx;",
  "uniform vec2 uSpin,uRec;uniform vec3 uBurst,uPaper,uInk,uSpark;",
  "float sat(float x){return clamp(x,0.,1.);}",
  "float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}",
  "float field(vec2 p){",
  " float u=uU;vec2 d=p-uSpin;float r=length(d);float a=atan(d.y,d.x);float soft=.012*u;",
  " float disc=smoothstep(uRec.x-soft,uRec.x+soft,r)*(1.-smoothstep(uRec.y-soft*1.6,uRec.y+soft*1.6,r));",
  " float zone=sat((r-uRec.x)/(uRec.y-uRec.x));",
  " float groove=.8+.2*sin(r/uCell*1.9)*sin(zone*31.);",
  " float sheen=pow(abs(cos(a-.8)),12.)*sin(zone*3.14159);",
  " float vinyl=disc*groove*(1.-.62*sheen);",
  " float nd=(r-uNeedle)/(.0055*u+uPx);vinyl*=1.-.9*exp(-nd*nd)*disc;",
  " vec2 q=p-uBurst.xy;float rr=length(q);float th=atan(q.y,q.x);float t=uTime;",
  " float s1=pow(.5+.5*sin(th*9.+t*.35),3.);float s2=pow(.5+.5*sin(th*14.-t*.55+1.3),6.);float s3=.5+.5*sin(th*37.+t*1.7);",
  " float R=uBurst.z*(1.+uEnergy*(.2*s1+.24*s2+.04*s3)+.07*uBeat*uEnergy+.1*uScratch*s3);",
  " float bs=.06*u;float burst=1.-smoothstep(R-bs,R+bs*.8,rr);",
  " float rays=pow(.5+.5*sin(th*19.+2.*sin(th*3.+t*.2)),30.)*(1.-smoothstep(R,R*1.5,rr))*smoothstep(R*.75,R,rr);",
  " burst=max(burst,rays*.75*uEnergy);",
  " burst*=smoothstep(uRec.x-soft,uRec.x+soft*4.,r);",
  " vec2 nc=p/uRes-.5;nc.x*=uRes.x/uRes.y;",
  " float tone=.14*smoothstep(.45,1.05,length(nc))*smoothstep(uRec.x,uRec.x+soft*5.,r);",
  " float f=max(vinyl,max(burst,tone));",
  " float ir=mix(-.3*u,length(uRes)*1.15,uIntro);f*=1.-smoothstep(ir-.35*u,ir,r);",
  " return sat(f);",
  "}",
  "float cover(vec2 p){",
  " vec2 g=mat2(.70710678,-.70710678,.70710678,.70710678)*p;",
  " vec2 cc=(floor(g/uCell)+.5)*uCell;",
  " vec2 c=mat2(.70710678,.70710678,-.70710678,.70710678)*cc;",
  " float f=field(c);",
  " float rad=sqrt(f)*uCell*.8;float dist=length(g-cc);",
  " return max(1.-smoothstep(rad-uPx*.9,rad+uPx*.9,dist),step(.985,f));",
  "}",
  "void main(){",
  " vec2 p=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y);",
  " vec2 o=vec2(1.,.6)*uPx*(1.1+5.*uScratch);",
  " float cr=cover(p+o);float cg=cover(p);float cb=cover(p-o);",
  " vec3 col=vec3(mix(uPaper.r,uInk.r,cr),mix(uPaper.g,uInk.g,cg),mix(uPaper.b,uInk.b,cb));",
  " float hr=length(p-uSpin);float hm=1.-smoothstep(uHole-uPx,uHole+uPx,hr);",
  " hm=max(hm,(1.-smoothstep(uPx*.6,uPx*1.4,abs(hr-uHole*1.9)))*.55);",
  " col=mix(col,uInk,hm*uIntro);",
  " float sc=uU*.085;vec2 sp=p/sc;sp.y+=uTime*.12;vec2 id=floor(sp);vec2 fr=fract(sp);",
  " float h=hash(id);vec2 pos=vec2(hash(id+3.1),hash(id+7.7))*.8+.1;",
  " float tw=pow(.5+.5*sin(uTime*(1.4+h*3.)+h*40.),6.)*step(.6,h);",
  " float sz=(.9+1.4*h)*uPx/sc;",
  " float s=step(abs(fr.x-pos.x),sz)*step(abs(fr.y-pos.y),sz)*tw*cg;",
  " col=mix(col,uSpark,s);",
  " col+=(hash(p+fract(uTime*7.)*91.)-.5)*.045;",
  " gl_FragColor=vec4(col,1.);",
  "}",
].join("\n");

function makeShader(gl: WebGLRenderingContext, type: number, src: string) {
  const s = gl.createShader(type);
  if (!s) return null;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    gl.deleteShader(s);
    return null;
  }
  return s;
}

/** Where the record and the burst sit, in px relative to the scene root. */
interface Geo {
  w: number;
  h: number;
  cx: number;
  cy: number;
  rv: number;
  bx: number;
  by: number;
  br: number;
}

export interface VinylHalftoneSceneProps {
  /** Ink preset: "rhythm" (hot pink on oxblood) or "newsprint" (light theme). */
  preset?: VinylPreset;
  /** Tempo of the burst's pulse. Must match --beat, which times the CSS side. */
  bpm?: number;
  /** Text that runs round the spinning label edge. */
  ringText: string;
  /** Label type: small title, subtitle, big word, its side note, credit lines. */
  label: { title: string; sub: string; big: string; aside?: string; credits: string[] };
  /** The element the starburst sits behind (the menu column). Must not be transformed. */
  burstRef?: React.RefObject<HTMLElement | null>;
  /** Corner pill that says the record can be scratched (fine pointers only). */
  hint?: string;
}

/**
 * The title type above it pulses with the burst through CSS
 * keyframes (`title-beat-*` in globals.css). The scene only lines their start
 * time up with the shader's clock, so nothing is restyled per frame.
 */
function VinylHalftoneScene({ preset = "rhythm", bpm = 120, ringText, label, burstRef, hint }: VinylHalftoneSceneProps) {
  const [gl, setGl] = React.useState(true);
  const [geo, setGeo] = React.useState<Geo | null>(null);

  const rootRef = React.useRef<HTMLDivElement>(null);
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const recRef = React.useRef<HTMLDivElement>(null);
  const hitRef = React.useRef<HTMLDivElement>(null);
  const parRef = React.useRef<HTMLDivElement>(null);
  const ringRef = React.useRef<SVGSVGElement>(null);
  const opts = React.useRef({ bpm, colors: PRESETS[preset] ?? PRESETS.rhythm });
  // Latest props for the animation loop, synced after render (never during it)
  React.useLayoutEffect(() => {
    opts.current = { bpm, colors: PRESETS[preset] ?? PRESETS.rhythm };
  });

  React.useEffect(() => {
    const root = rootRef.current;
    const rec = recRef.current;
    const hit = hitRef.current;
    if (!root || !rec || !hit) return;
    const host = root.parentElement ?? root;
    const G: Geo = { w: 1, h: 1, cx: 0, cy: 0, rv: 1, bx: 0, by: 0, br: 1 };
    const L = { rot: 0, vel: 0, scratching: false, lastA: 0, lastT: 0, scratch: 0, mx: 0, my: 0, sx: 0, sy: 0 };

    // ---- the plate ----
    const canvas = canvasRef.current;
    let ctx: WebGLRenderingContext | null = null;
    let prog: WebGLProgram | null = null;
    const U: Record<string, WebGLUniformLocation | null> = {};
    let soft = false;
    if (canvas) {
      try {
        ctx = (canvas.getContext("webgl", { premultipliedAlpha: true, antialias: false, alpha: true }) ||
          canvas.getContext("experimental-webgl")) as WebGLRenderingContext | null;
      } catch {
        ctx = null;
      }
    }
    if (ctx) {
      const vs = makeShader(ctx, ctx.VERTEX_SHADER, VERT);
      const fs = makeShader(ctx, ctx.FRAGMENT_SHADER, FRAG);
      const p = vs && fs ? ctx.createProgram() : null;
      if (p && vs && fs) {
        ctx.attachShader(p, vs);
        ctx.attachShader(p, fs);
        ctx.linkProgram(p);
        if (ctx.getProgramParameter(p, ctx.LINK_STATUS)) prog = p;
      }
      if (prog) {
        ctx.useProgram(prog);
        const buf = ctx.createBuffer();
        ctx.bindBuffer(ctx.ARRAY_BUFFER, buf);
        ctx.bufferData(ctx.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), ctx.STATIC_DRAW);
        const loc = ctx.getAttribLocation(prog, "a");
        ctx.enableVertexAttribArray(loc);
        ctx.vertexAttribPointer(loc, 2, ctx.FLOAT, false, 0, 0);
        for (const k of ["uRes", "uTime", "uCell", "uU", "uIntro", "uBeat", "uEnergy", "uNeedle", "uScratch", "uHole",
          "uPx", "uSpin", "uRec", "uBurst", "uPaper", "uInk", "uSpark"])
          U[k] = ctx.getUniformLocation(prog, k);
        const dbg = ctx.getExtension("WEBGL_debug_renderer_info");
        const name = dbg ? String(ctx.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : "";
        soft = /swiftshader|llvmpipe|software/i.test(name);
      } else ctx = null;
    }
    // No WebGL: the CSS dot screen stands in (it needs the measured geometry)
    let dots = !ctx;

    // ---- measuring: CSS owns the layout, the plate follows it ----
    let scale = 1;
    const measure = () => {
      const rr = root.getBoundingClientRect();
      const r = rec.getBoundingClientRect();
      G.w = Math.max(1, rr.width);
      G.h = Math.max(1, rr.height);
      G.cx = r.left - rr.left + r.width / 2;
      G.cy = r.top - rr.top + r.height / 2;
      G.rv = Math.max(1, r.width / 2);
      const t = burstRef?.current;
      if (t) {
        // Centre on the content box (the column's top padding clears the record in portrait)
        const r0 = t.getBoundingClientRect();
        const cs = getComputedStyle(t);
        const top = r0.top + (parseFloat(cs.paddingTop) || 0);
        const bh = Math.max(1, r0.height - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.paddingBottom) || 0));
        G.bx = r0.left - rr.left + r0.width / 2;
        G.by = top - rr.top + bh / 2;
        // Wide enough to sit behind the menu, never so wide it swallows the record
        G.br = Math.min(Math.max(r0.width, bh) * 0.5, Math.min(r0.width, bh) * 0.6);
      } else {
        G.bx = G.w * 0.72;
        G.by = G.h * 0.5;
        G.br = Math.min(G.w, G.h) * 0.3;
      }
      if (dots) setGeo({ ...G });
      if (!canvas || !ctx) return;
      // Pixel budget: dense screens and software GPUs drop below DPR 1 rather than stall.
      const budget = soft ? 1.1e6 : 2.4e6;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      scale = Math.min(dpr, Math.sqrt(budget / (G.w * G.h)));
      canvas.width = Math.max(1, Math.round(G.w * scale));
      canvas.height = Math.max(1, Math.round(G.h * scale));
      canvas.style.width = G.w + "px";
      canvas.style.height = G.h + "px";
      ctx.viewport(0, 0, canvas.width, canvas.height);
    };
    measure();
    if (dots) setGl(false);
    const ro = new ResizeObserver(measure);
    ro.observe(root);
    ro.observe(rec);
    const target = burstRef?.current;
    if (target) ro.observe(target);
    // Webfonts can move the menu without resizing the root
    document.fonts?.ready.then(measure).catch(() => {});

    const t0 = performance.now();
    let last = t0;
    let raf = 0;

    const frame = (now: number) => {
      const o = opts.current;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const ms = now - t0;

      // ---- the platter: spins up from a standstill, the flick decays back to 33⅓ ----
      if (!L.scratching) {
        L.vel += (MOTOR - L.vel) * Math.min(1, dt * 2.2);
        L.rot += L.vel * dt;
      }
      const off = L.scratching ? 1 : Math.min(1, Math.abs(L.vel - MOTOR) / 500);
      L.scratch += (off - L.scratch) * Math.min(1, dt * 8);
      if (ringRef.current) ringRef.current.style.rotate = (L.rot % 360).toFixed(2) + "deg";
      // Scratch audio follows the hand; a record held still (no moves lately) goes quiet
      if (L.scratching) scratchUpdate(now - L.lastT > 60 ? 0 : Math.abs(L.vel));

      // ---- parallax ----
      L.sx += (L.mx - L.sx) * Math.min(1, dt * 3);
      L.sy += (L.my - L.sy) * Math.min(1, dt * 3);
      const u = G.rv * 1.15;
      const px = L.sx * u * 0.012;
      const py = L.sy * u * 0.012;
      if (parRef.current) parRef.current.style.translate = (-px * 0.6).toFixed(1) + "px " + (-py * 0.6).toFixed(1) + "px";

      const beat = beatAt(ms, o.bpm);

      if (ctx && prog && canvas) {
        const c = o.colors;
        const s = scale;
        const intro = clamp01(ms / INTRO_MS);
        const ie = 1 - Math.pow(1 - intro, 3);
        const rl = G.rv * INNER;
        const band = G.rv - rl;
        const walk = 0.5 - 0.5 * Math.cos((ms / NEEDLE_MS) * Math.PI * 2);
        const needle = G.rv - band * 0.1 - band * 0.8 * walk;
        const cell = Math.max(4.5, Math.min(10, G.rv * 0.0144));
        ctx.uniform2f(U.uRes, canvas.width, canvas.height);
        ctx.uniform1f(U.uTime, ms / 1000);
        ctx.uniform1f(U.uCell, cell * s);
        ctx.uniform1f(U.uU, u * s);
        ctx.uniform1f(U.uPx, s);
        ctx.uniform1f(U.uIntro, ie);
        ctx.uniform1f(U.uBeat, beat);
        ctx.uniform1f(U.uEnergy, 1);
        ctx.uniform1f(U.uScratch, L.scratch);
        ctx.uniform1f(U.uHole, G.rv * HOLE * s);
        ctx.uniform1f(U.uNeedle, needle * s);
        ctx.uniform2f(U.uSpin, (G.cx - px * 0.6) * s, (G.cy - py * 0.6) * s);
        ctx.uniform2f(U.uRec, rl * s, G.rv * s);
        ctx.uniform3f(U.uBurst, (G.bx + px) * s, (G.by + py) * s, G.br * s);
        const P = rgb(c.paper, [0.95, 0.41, 0.49]);
        const I = rgb(c.ink, [0.11, 0.03, 0.04]);
        const K = rgb(c.spark, [1, 1, 1]);
        ctx.uniform3f(U.uPaper, P[0], P[1], P[2]);
        ctx.uniform3f(U.uInk, I[0], I[1], I[2]);
        ctx.uniform3f(U.uSpark, K[0], K[1], K[2]);
        ctx.clearColor(0, 0, 0, 0);
        ctx.clear(ctx.COLOR_BUFFER_BIT);
        ctx.drawArrays(ctx.TRIANGLES, 0, 3);
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    // ---- the beat in CSS: start every title-beat-* animation on the shader's clock ----
    const syncBeat = () => {
      for (const a of host.getAnimations({ subtree: true }))
        if (a instanceof CSSAnimation && a.animationName.startsWith("title-beat")) a.startTime = t0;
    };
    // Line up any that start (or restart) later too
    const onAnimStart = (e: AnimationEvent) => {
      if (e.animationName.startsWith("title-beat")) syncBeat();
    };
    syncBeat();
    host.addEventListener("animationstart", onAnimStart);

    // ---- scratching (on the record only) ----
    const angleOf = (e: PointerEvent) => {
      const r = rec.getBoundingClientRect();
      return Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2));
    };
    const onDown = (e: PointerEvent) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      e.preventDefault();
      L.scratching = true;
      L.lastA = angleOf(e);
      L.lastT = performance.now();
      hit.dataset.scratch = "true";
      scratchStart();
      try {
        hit.setPointerCapture(e.pointerId);
      } catch {
        /* pointer already gone */
      }
    };
    const onMove = (e: PointerEvent) => {
      if (!L.scratching) return;
      const a = angleOf(e);
      const now = performance.now();
      const da = (angleDelta(a, L.lastA) * 180) / Math.PI;
      const dts = Math.max(0.008, (now - L.lastT) / 1000);
      L.rot += da;
      L.vel = L.vel * 0.5 + (da / dts) * 0.5;
      L.lastA = a;
      L.lastT = now;
    };
    const onUp = () => {
      L.scratching = false;
      delete hit.dataset.scratch;
      scratchStop();
    };
    // ---- parallax: the whole window leans the record (mouse only) ----
    const onLean = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      L.mx = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      L.my = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
    };
    const onOut = () => {
      L.mx = 0;
      L.my = 0;
    };
    hit.addEventListener("pointerdown", onDown);
    hit.addEventListener("pointermove", onMove);
    hit.addEventListener("pointerup", onUp);
    hit.addEventListener("pointercancel", onUp);
    hit.addEventListener("lostpointercapture", onUp);
    window.addEventListener("pointermove", onLean, { passive: true });
    document.documentElement.addEventListener("pointerleave", onOut);
    const onLost = (e: Event) => {
      e.preventDefault();
      dots = true;
      setGeo({ ...G });
      setGl(false);
    };
    canvas?.addEventListener("webglcontextlost", onLost);

    return () => {
      cancelAnimationFrame(raf);
      scratchStop();
      ro.disconnect();
      hit.removeEventListener("pointerdown", onDown);
      hit.removeEventListener("pointermove", onMove);
      hit.removeEventListener("pointerup", onUp);
      hit.removeEventListener("pointercancel", onUp);
      hit.removeEventListener("lostpointercapture", onUp);
      window.removeEventListener("pointermove", onLean);
      document.documentElement.removeEventListener("pointerleave", onOut);
      canvas?.removeEventListener("webglcontextlost", onLost);
      host.removeEventListener("animationstart", onAnimStart);
    };
  }, [burstRef]);

  const ringR = INNER * 0.925 * 1000;
  const ringFont = 27;
  const ringId = React.useId().replace(/[^a-zA-Z0-9_-]/g, "");

  return (
    <div ref={rootRef} className="vhs-root" aria-hidden="true">
      {gl ? <canvas ref={canvasRef} className="vhs-canvas" /> : <Dots geo={geo} />}

      <div ref={recRef} className="vhs-record">
        <div ref={parRef} className="vhs-par">
          <svg ref={ringRef} className="vhs-ring" viewBox="-1000 -1000 2000 2000">
            <g>
              <defs>
                <path
                  id={ringId}
                  d={`M ${-ringR} 0 A ${ringR} ${ringR} 0 1 1 ${ringR} 0 A ${ringR} ${ringR} 0 1 1 ${-ringR} 0`}
                />
              </defs>
              <circle
                r={INNER * 985}
                fill="none"
                stroke="currentColor"
                strokeWidth={14}
                strokeDasharray="7 15.5"
                opacity={0.55}
              />
              <circle
                r={ringR - ringFont * 0.95}
                fill="none"
                stroke="currentColor"
                strokeWidth={0.75}
                vectorEffect="non-scaling-stroke"
                opacity={0.35}
              />
              <text fontSize={ringFont} opacity={0.62}>
                <textPath href={"#" + ringId}>{ringText + ringText + ringText}</textPath>
              </text>
            </g>
          </svg>
          <div className="vhs-label">
            <span className="vhs-title">{label.title}</span>
            <span className="vhs-sub">{label.sub}</span>
            <span className="vhs-big">
              <b>{label.big}</b>
              {label.aside ? <span className="vhs-aside">{label.aside}</span> : null}
            </span>
            <span className="vhs-cred">
              {label.credits.map((c, i) => (
                <React.Fragment key={i}>
                  {i ? <br /> : null}
                  {c}
                </React.Fragment>
              ))}
            </span>
          </div>
        </div>
        {/* The only part of the scene that takes pointer events: a circle over the vinyl */}
        <div ref={hitRef} className="vhs-hit" data-cursor="grab" />
      </div>

      {hint ? (
        <p className="vhs-hint">
          <i />
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/** CSS dot screen standing in where WebGL is missing (or the context was lost). */
function Dots({ geo }: { geo: Geo | null }) {
  if (!geo) return <div className="vhs-dots" />;
  const { cx, cy, rv, bx, by, br } = geo;
  const rl = rv * INNER;
  const u = rv * 1.15;
  const mask =
    `radial-gradient(circle at ${cx}px ${cy}px, transparent ${rl}px, #000 ${rl + u * 0.03}px, #000 ${rv}px, ` +
    `transparent ${rv + u * 0.03}px), radial-gradient(circle at ${bx}px ${by}px, #000 ${br * 0.9}px, transparent ` +
    `${br * 1.5}px), radial-gradient(circle at ${cx}px ${cy}px, #000 ${rv * HOLE}px, transparent ${rv * HOLE + 1}px)`;
  return (
    <div
      className="vhs-dots"
      style={{
        WebkitMaskImage: mask,
        maskImage: mask,
        ["--vhs-cell" as string]: Math.max(4.5, Math.min(10, rv * 0.0144)) * 1.15 + "px",
      }}
    />
  );
}

export default React.memo(VinylHalftoneScene);
