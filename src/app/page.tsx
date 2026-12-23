"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, ArrowLeft, Loader2 } from "lucide-react";
import { supabaseConfigured } from "@/lib/supabase";
import { createRoom, joinRoom } from "@/lib/actions";
import { nameKey, playerKey } from "@/lib/utils";
import { useTheme } from "@/lib/theme";
import ThemeToggle from "@/components/ThemeToggle";
import VinylCursor from "@/components/game/VinylCursor";
import VinylHalftoneScene from "@/components/title/VinylHalftoneScene";
import HowToPlay from "@/components/title/HowToPlay";
import SfxToggle from "@/components/title/SfxToggle";
import { click, isUnlocked, needleDrop, sleep, unlock } from "@/lib/sfx";
import { ArcadeButton, CodeSlots, Magnetic, shake, TITLE_BPM } from "@/components/title/TitleBits";

const CODE_LEN = 5;
/** How long the spot-color wipe runs before the room route takes over */
const WIPE_MS = 380;
/** Menu <-> join panel: a short slide with a little give */
const PANEL_SPRING = { type: "spring", bounce: 0.2, duration: 0.45 } as const;

const RING_TEXT = "Side A  ·  33⅓ RPM  ·  Stereo  ·  Aux Stories  ·  Rate the Story  ·  ";
const LABEL = {
  title: "Aux Stories",
  sub: "music party game",
  big: "Drop It",
  aside: `${TITLE_BPM} BPM`,
  credits: ["Pass the Aux", "2–8 players · Live"],
};

/** CSS custom property for the staggered entrance */
const rise = (i: number) => ({ "--i": i }) as React.CSSProperties;

export default function Home() {
  const router = useRouter();
  const theme = useTheme();
  const [name, setName] = useState(() =>
    typeof window === "undefined" ? "" : (localStorage.getItem(nameKey) ?? "")
  );
  const [code, setCode] = useState("");
  const [mode, setMode] = useState<"menu" | "join">("menu");
  const [busy, setBusy] = useState<"create" | "join" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);

  const columnRef = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const nameFieldRef = useRef<HTMLDivElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const codeFieldRef = useRef<HTMLDivElement>(null);
  const joinBtnRef = useRef<HTMLButtonElement>(null);
  const wasJoin = useRef(false);

  // Back from the join panel: give focus back to the key that opened it
  useEffect(() => {
    if (mode === "menu" && wasJoin.current) joinBtnRef.current?.focus();
    wasJoin.current = mode === "join";
  }, [mode]);

  // Sound effects: warm the audio context up on the first gesture anywhere on
  // the title (typing a name counts), so the first key press clicks on time.
  // Leaving the title parks the context; nothing keeps running in the room.
  useEffect(() => {
    const events = ["pointerdown", "pointerup", "keydown", "touchend"] as const;
    const onGesture = () => {
      unlock();
      if (isUnlocked()) events.forEach((t) => window.removeEventListener(t, onGesture, true));
    };
    events.forEach((t) => window.addEventListener(t, onGesture, { capture: true, passive: true }));
    return () => {
      events.forEach((t) => window.removeEventListener(t, onGesture, true));
      sleep();
    };
  }, []);

  const fail = useCallback((message: string, field: HTMLElement | null, focus?: HTMLInputElement | null) => {
    setError(message);
    shake(field);
    focus?.focus();
  }, []);

  const needName = () => {
    if (name.trim()) return true;
    fail("Enter a player name first.", nameFieldRef.current, nameRef.current);
    return false;
  };

  /** Success: wipe the screen in spot color, then hand over to the room */
  const enterRoom = (c: string, playerId: string) => {
    localStorage.setItem(nameKey, name.trim());
    localStorage.setItem(playerKey(c), playerId);
    setLeaving(true);
    router.prefetch(`/room/${c}`, { kind: "full" }); // loads behind the wipe
    window.setTimeout(() => router.push(`/room/${c}`), WIPE_MS);
  };

  const onCreate = async () => {
    if (busy || !needName()) return;
    setBusy("create");
    setError(null);
    try {
      const { code: c, playerId } = await createRoom(name);
      enterRoom(c, playerId);
    } catch (e) {
      fail((e as Error).message, nameFieldRef.current);
      setBusy(null);
    }
  };

  const onJoin = async () => {
    if (busy || !needName()) return;
    if (code.length < CODE_LEN) {
      fail("Enter the 5-character code from the host's screen.", codeFieldRef.current, codeRef.current);
      return;
    }
    setBusy("join");
    setError(null);
    try {
      const existing = localStorage.getItem(playerKey(code)) ?? undefined;
      const { code: c, playerId } = await joinRoom(code, name, existing);
      enterRoom(c, playerId);
    } catch (e) {
      fail((e as Error).message, codeFieldRef.current, codeRef.current);
      setBusy(null);
    }
  };

  const openJoin = () => {
    click();
    setError(null);
    setMode("join");
  };
  const closeJoin = () => {
    click();
    setError(null);
    setMode("menu");
  };

  return (
    <main
      data-leaving={leaving ? "true" : undefined}
      className="game-screen title-screen"
      style={{ "--beat": `${60 / TITLE_BPM}s` } as React.CSSProperties}
    >
      {/* Two-ink halftone print: the scratchable record + the BPM starburst
          behind the menu column. The preset follows the theme. */}
      <VinylHalftoneScene
        preset={theme === "light" ? "newsprint" : "rhythm"}
        bpm={TITLE_BPM}
        ringText={RING_TEXT}
        label={LABEL}
        burstRef={columnRef}
        hint="Drag the record to scratch"
      />

      {/* The content layer lets pointer events through to the record; only
          the actual controls take them. */}
      <div inert={leaving} className="game-content title-layout">
        <header className="title-top">
          <span className="rise title-stamp" style={rise(0)}>
            Side A · 33⅓ RPM
          </span>
          <div className="rise flex items-center gap-3" style={rise(0)}>
            <span className="pointer-events-auto">
              <HowToPlay />
            </span>
            <Magnetic className="pointer-events-auto">
              <SfxToggle className="arcade-round" />
            </Magnetic>
            <Magnetic className="pointer-events-auto">
              <ThemeToggle className="arcade-round" />
            </Magnetic>
          </div>
        </header>

        {/* No transform on this element: the starburst is centred on it */}
        <section ref={columnRef} className="title-column">
          <p className="rise title-stamp self-start" style={rise(1)}>
            Music party game · 2–8 players
          </p>

          <h1 className="rise title-display" style={rise(2)}>
            <span className="title-line" data-text="Aux">
              Aux
            </span>{" "}
            <span className="title-line" data-text="Stories">
              Stories
            </span>
          </h1>

          <p className="rise title-tag" style={rise(3)}>
            One photo. Everyone picks the song. Rate each other&apos;s story out of ten hearts.
          </p>

          {!supabaseConfigured && (
            <div role="alert" className="rise title-alert" style={rise(4)}>
              <AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden />
              <p>
                Supabase isn&apos;t configured yet. Add NEXT_PUBLIC_SUPABASE_URL and
                NEXT_PUBLIC_SUPABASE_ANON_KEY to .env.local, then restart the dev server.
              </p>
            </div>
          )}

          {/* Main menu */}
          <form
            className="pointer-events-auto flex w-full flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              void (mode === "join" ? onJoin() : onCreate());
            }}
          >
            <div ref={nameFieldRef} className="rise flex flex-col gap-2" style={rise(4)}>
              <label htmlFor="display-name" className="title-stamp self-start">
                Player name
              </label>
              <input
                ref={nameRef}
                id="display-name"
                name="nickname"
                autoComplete="nickname"
                spellCheck={false}
                suppressHydrationWarning
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (error) setError(null);
                }}
                maxLength={16}
                placeholder="e.g. DJ Kenzo…"
                className="game-input px-4 py-3.5"
              />
            </div>

            {/* Menu and join panel share one slot (fixed min height: no layout
                shift). popLayout lets the incoming panel lay out at once while
                the old one slides away; both are springs, so rapid toggling
                reverses mid-flight instead of queueing. */}
            <div className="rise relative min-h-[8.75rem]" style={rise(5)}>
              <AnimatePresence mode="popLayout" initial={false}>
                {mode === "menu" ? (
                  <motion.div
                    key="menu"
                    initial={{ opacity: 0, x: -48 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -48, pointerEvents: "none" }}
                    transition={PANEL_SPRING}
                    className="flex w-full flex-col gap-3"
                  >
                    <ArcadeButton
                      type="submit"
                      onClick={needleDrop}
                      disabled={busy !== null}
                      className="title-play flex items-center justify-center gap-3 py-3.5 text-2xl"
                    >
                      {busy === "create" ? (
                        <Loader2 size={22} className="animate-spin" aria-hidden />
                      ) : (
                        <span aria-hidden>▶</span>
                      )}
                      Create room
                    </ArcadeButton>
                    <ArcadeButton
                      ref={joinBtnRef}
                      variant="secondary"
                      onClick={openJoin}
                      disabled={busy !== null}
                      className="flex items-center justify-center py-3 text-xl"
                    >
                      Join room
                    </ArcadeButton>
                  </motion.div>
                ) : (
                  <motion.div
                    key="join"
                    initial={{ opacity: 0, x: 48 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 48, pointerEvents: "none" }}
                    transition={PANEL_SPRING}
                    className="flex w-full flex-col gap-3"
                  >
                    <div ref={codeFieldRef}>
                      <CodeSlots
                        ref={codeRef}
                        value={code}
                        length={CODE_LEN}
                        autoFocus
                        onEscape={closeJoin}
                        onChange={(v) => {
                          setCode(v);
                          if (error) setError(null);
                        }}
                      />
                    </div>
                    <div className="flex gap-3">
                      <ArcadeButton
                        variant="secondary"
                        onClick={closeJoin}
                        aria-label="Back to menu"
                        className="flex w-14 shrink-0 items-center justify-center"
                      >
                        <ArrowLeft size={20} aria-hidden />
                      </ArcadeButton>
                      <ArcadeButton
                        type="submit"
                        onClick={needleDrop}
                        disabled={busy !== null}
                        className="title-play flex flex-1 items-center justify-center gap-3 py-3 text-xl"
                      >
                        {busy === "join" ? <Loader2 size={20} className="animate-spin" aria-hidden /> : null}
                        Join ▶
                      </ArcadeButton>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <p aria-live="polite" className="title-error" data-empty={error ? undefined : "true"}>
              {error}
            </p>
          </form>

          <div className="rise flex flex-wrap items-center gap-x-3 gap-y-1 self-start" style={rise(6)}>
            <p className="title-stamp title-foot">
              <span className="game-blink" aria-hidden>
                ●
              </span>{" "}
              {mode === "join" ? "Type the code · press Enter" : "Type a name · press Enter"}
            </p>
            {/* A stamp, not bare text: it sits on the ink burst, where ink type vanishes */}
            <span className="title-stamp title-foot title-version">
              <span className="sr-only">Version </span>v{process.env.NEXT_PUBLIC_APP_VERSION}
            </span>
          </div>
        </section>
      </div>

      {/* Exit wipe into the room */}
      <div className="game-wipe" aria-hidden>
        <span>Dropping in…</span>
      </div>

      <VinylCursor />
    </main>
  );
}
