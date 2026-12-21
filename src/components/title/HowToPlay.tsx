"use client";

import { memo, useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";
import { useMounted } from "@/components/game/useMounted";
import { click } from "@/lib/sfx";

const STEPS = [
  {
    title: "One Photo",
    body: "The host picks a photo, or loads a saved Pinterest board.",
  },
  {
    title: "Pick Your Song & Style It",
    body: "Everyone pairs a track with the photo and customizes their story with stickers.",
  },
  {
    title: "Focus Rating (Synced)",
    body: "Everyone watches and rates the exact same story at the same time, out of 10 hearts.",
  },
  {
    title: "Crown the Winner",
    body: "The winning story auto-plays at the end of each round. Optional round leaderboard, plus an end-of-game highlights carousel.",
  },
] as const;

const SHEET_SPRING = { type: "spring", bounce: 0.22, duration: 0.5 } as const;
const FOCUSABLE = 'button:not(:disabled), [href], input:not(:disabled), [tabindex]:not([tabindex="-1"])';

/**
 * "How to play" stamp + a record-sleeve dialog with the four steps.
 * The dialog is portaled to <body> (above the title scene, the menu and any
 * transformed ancestor). Esc, the backdrop and the close keys shut it, Tab
 * stays inside it, and focus goes back to the stamp afterwards.
 */
function HowToPlay() {
  const [open, setOpen] = useState(false);
  const mounted = useMounted();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  const close = useCallback(() => {
    setOpen(false);
    toggleRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (!open) return;
    const sheet = sheetRef.current;
    sheet?.querySelector<HTMLElement>("[data-autofocus]")?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
        return;
      }
      if (e.key !== "Tab" || !sheet) return;
      const items = Array.from(sheet.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === first || !sheet.contains(document.activeElement))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !sheet.contains(document.activeElement))) {
        e.preventDefault();
        first.focus();
      }
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, close]);

  return (
    <>
      <button
        ref={toggleRef}
        type="button"
        data-nopress
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          click();
          setOpen(true);
        }}
        className="htp-toggle"
      >
        <span className="htp-toggle-q" aria-hidden>
          ?
        </span>
        How to play
      </button>

      {mounted &&
        createPortal(
          <AnimatePresence>
            {open && (
              <div className="htp-layer" key="htp">
                <motion.div
                  className="htp-backdrop"
                  aria-hidden
                  onClick={close}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.22 }}
                />
                <motion.div
                  ref={sheetRef}
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby={titleId}
                  className="htp-sheet"
                  initial={{ opacity: 0, y: 56, rotate: -5, scale: 0.94 }}
                  animate={{ opacity: 1, y: 0, rotate: -1.2, scale: 1 }}
                  exit={{ opacity: 0, y: 40, rotate: 3, scale: 0.96, transition: { duration: 0.2, ease: [0.4, 0, 1, 1] } }}
                  transition={SHEET_SPRING}
                >
                  <div className="htp-dots" aria-hidden />
                  <header className="htp-head">
                    <p className="htp-kicker">Liner notes · Side A</p>
                    <h2 id={titleId} className="htp-title" data-text="How to play">
                      How to play
                    </h2>
                    <button type="button" data-nopress onClick={close} aria-label="Close how to play" className="htp-x">
                      <X size={20} aria-hidden />
                    </button>
                  </header>
                  <ol className="htp-steps">
                    {STEPS.map((s, i) => (
                      <motion.li
                        key={s.title}
                        className="htp-step"
                        initial={{ opacity: 0, x: 24 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ ...SHEET_SPRING, delay: 0.08 + i * 0.06 }}
                      >
                        <span className="htp-num" aria-hidden>
                          {i + 1}
                        </span>
                        <div>
                          <h3 className="htp-step-title">{s.title}</h3>
                          <p className="htp-step-body">{s.body}</p>
                        </div>
                      </motion.li>
                    ))}
                  </ol>
                  <button type="button" data-nopress data-autofocus onClick={close} className="htp-go">
                    Got it <span aria-hidden>▶</span>
                  </button>
                </motion.div>
              </div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </>
  );
}

export default memo(HowToPlay);
