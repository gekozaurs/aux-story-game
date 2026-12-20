"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, ArrowLeft, Loader2 } from "lucide-react";
import { supabaseConfigured } from "@/lib/supabase";
import { createRoom, joinRoom } from "@/lib/actions";
import { nameKey, playerKey } from "@/lib/utils";
import { INTRO_KEY } from "@/lib/themeScript";
import { useTheme } from "@/lib/theme";
import { DISPLAY_FAMILY, TEXT_FAMILY } from "@/lib/fonts";
import ThemeToggle from "@/components/ThemeToggle";
import VinylHalftonePreloader from "@/components/ui/vinyl-halftone-preloader";
import ScratchRecord from "@/components/title/ScratchRecord";
import { ArcadeButton, CodeSlots, EqBars, Magnetic, shake, TITLE_BPM } from "@/components/title/TitleBits";

const CODE_LEN = 5;
/** How long the spot-color wipe runs before the room route takes over */
const WIPE_MS = 380;
/** Menu <-> join panel: a short slide with a little give */
const PANEL_SPRING = { type: "spring", bounce: 0.2, duration: 0.45 } as const;

const noopSubscribe = () => () => {};
/** Has the intro already played in this tab? (server + hydration: "no") */
const readIntroSeen = () => {
  try {
    return sessionStorage.getItem(INTRO_KEY) === "1";
  } catch {
    return false;
  }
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

  const nameRef = useRef<HTMLInputElement>(null);
  const nameFieldRef = useRef<HTMLDivElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const codeFieldRef = useRef<HTMLDivElement>(null);
  const joinBtnRef = useRef<HTMLButtonElement>(null);
  const wasJoin = useRef(false);

  // The arcade gate plays once per browser session; coming back from a room skips it.
  // (A <head> script also hides it before paint, so it never flashes.)
  const introSeen = useSyncExternalStore(noopSubscribe, readIntroSeen, () => false);
  const [introDone, setIntroDone] = useState(false);
  const [entered, setEntered] = useState(false);
  const showIntro = !introSeen && !introDone;
  const reveal = useCallback(() => setEntered(true), []);
  const finishIntro = useCallback(() => {
    try {
      sessionStorage.setItem(INTRO_KEY, "1");
    } catch {
      /* private mode */
    }
    document.documentElement.dataset.intro = "seen";
    setEntered(true);
    setIntroDone(true);
  }, []);

  // Back from the join panel: give focus back to the key that opened it
  useEffect(() => {
    if (mode === "menu" && wasJoin.current) joinBtnRef.current?.focus();
    wasJoin.current = mode === "join";
  }, [mode]);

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
    setError(null);
    setMode("join");
  };
  const closeJoin = () => {
    setError(null);
    setMode("menu");
  };

  return (
    <main
      data-entered={entered ? "true" : undefined}
      data-leaving={leaving ? "true" : undefined}
      className="game-screen relative isolate min-h-dvh overflow-hidden"
      style={{ "--beat": `${60 / TITLE_BPM}s` } as React.CSSProperties}
    >
      {/* Screenprint backdrop: halftone fade + the scratchable record */}
      <div className="game-halftone" aria-hidden />
      <ScratchRecord />

      {/* The content layer lets pointer events through to the record; only
          the actual controls take them. */}
      <div
        inert={showIntro || leaving}
        className="game-content pointer-events-none relative z-10 mx-auto flex min-h-dvh max-w-5xl flex-col px-5 sm:px-8"
      >
        <header className="rise flex items-center justify-between pt-5" style={rise(0)}>
          <span className="game-kicker" style={{ color: "var(--g-muted)" }}>
            Side A · 33⅓ RPM
          </span>
          <Magnetic className="pointer-events-auto">
            <ThemeToggle className="arcade-round" />
          </Magnetic>
        </header>

        <section className="flex flex-1 flex-col justify-center py-10">
          <p className="rise game-kicker mb-5" style={{ ...rise(1), color: "var(--g-accent)" }}>
            Music party game · 2–8 players
          </p>
          <div className="rise relative self-start" style={rise(2)}>
            <EqBars />
            <div className="title-kick origin-bottom-left">
              <h1 className="game-title">
                Aux
                <br />
                Stories
              </h1>
            </div>
          </div>
          <p
            className="rise mt-8 max-w-sm text-[17px] leading-snug font-semibold"
            style={{ ...rise(3), color: "var(--g-muted)" }}
          >
            One photo. Everyone picks the song. Rate each other&apos;s story out of ten hearts.
          </p>

          {!supabaseConfigured && (
            <div
              role="alert"
              className="rise pointer-events-auto mt-6 flex max-w-md gap-3 rounded-xl border-2 p-4 text-sm font-semibold"
              style={{ ...rise(4), borderColor: "var(--g-accent)" }}
            >
              <AlertTriangle size={18} className="mt-0.5 shrink-0" style={{ color: "var(--g-accent)" }} aria-hidden />
              <p>
                Supabase isn&apos;t configured yet. Add NEXT_PUBLIC_SUPABASE_URL and
                NEXT_PUBLIC_SUPABASE_ANON_KEY to .env.local, then restart the dev server.
              </p>
            </div>
          )}

          {/* Main menu */}
          <form
            className="pointer-events-auto mt-9 flex w-full max-w-md flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              void (mode === "join" ? onJoin() : onCreate());
            }}
          >
            <div ref={nameFieldRef} className="rise flex flex-col gap-1.5" style={rise(4)}>
              <label htmlFor="display-name" className="game-kicker" style={{ color: "var(--g-muted)" }}>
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
            <div className="rise relative min-h-[140px]" style={rise(5)}>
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
                      disabled={busy !== null}
                      className="flex items-center justify-center gap-3 py-3.5 text-2xl"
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
                        disabled={busy !== null}
                        className="flex flex-1 items-center justify-center gap-3 py-3 text-xl"
                      >
                        {busy === "join" ? <Loader2 size={20} className="animate-spin" aria-hidden /> : null}
                        Join ▶
                      </ArcadeButton>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <p aria-live="polite" className="min-h-[1.5rem] text-sm font-semibold" style={{ color: "var(--g-accent)" }}>
              {error}
            </p>
          </form>
        </section>

        <footer className="rise flex items-center justify-between pb-5" style={rise(6)}>
          <span className="game-kicker game-blink" style={{ color: "var(--g-muted)" }}>
            ● {mode === "join" ? "Type the code · press Enter" : "Type a name · press Enter"}
          </span>
        </footer>
      </div>

      {/* Exit wipe into the room */}
      <div className="game-wipe" aria-hidden>
        <span>Dropping in…</span>
      </div>

      {/* Arcade gate: plays once per session. Enter skips the load, then presses Play.
          The preset follows the theme (rhythm = the oxblood dark palette). */}
      {showIntro && (
        <div className="intro-gate fixed inset-0 z-50">
          <VinylHalftonePreloader
            key={theme}
            enter="click"
            durationMs={2200}
            preset={theme === "light" ? "newsprint" : "rhythm"}
            title="AUX STORIES"
            subtitle="music party game"
            loadingWord="Cueing"
            readyWord="Drop It"
            credits={["Pass the Aux", "Multiplayer · Live"]}
            ringText="Side A  ·  33⅓ RPM  ·  Stereo  ·  Aux Stories  ·  Rate the Story  ·  "
            stages={["Tuning", "Dropping", "Spinning", "Play"]}
            hint="Drag the record to scratch"
            bpm={TITLE_BPM}
            displayFamily={DISPLAY_FAMILY}
            textFamily={TEXT_FAMILY}
            fontHref={null}
            height="100dvh"
            onReveal={reveal}
            onComplete={finishIntro}
          />
          <button
            type="button"
            data-nopress
            onClick={finishIntro}
            className="absolute top-4 left-4 z-10 rounded-full border-2 px-4 py-2 text-[11px] font-extrabold tracking-[0.18em] uppercase"
            style={{ background: "var(--paper)", color: "var(--ink)", borderColor: "var(--ink)", fontFamily: TEXT_FAMILY }}
          >
            Skip intro
          </button>
        </div>
      )}
    </main>
  );
}
