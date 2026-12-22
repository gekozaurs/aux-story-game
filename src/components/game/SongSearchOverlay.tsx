"use client";

import { memo, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { Check, Loader2, Search, X } from "lucide-react";
import type { TrackResult } from "@/types/game";
import { fmtTime } from "@/lib/utils";
import { useMounted } from "./useMounted";

/** Stable id of a search hit: its iTunes id (catalog), else its YouTube id (demo tracks) */
export const trackId = (t: TrackResult) => (t.itunesId ? `it:${t.itunesId}` : `yt:${t.videoId}`);

interface Props {
  open: boolean;
  onClose: () => void;
  onPick: (t: TrackResult) => void;
  selectedId: string | null;
}

/**
 * Full-screen song search. The game blurs out behind a paper scrim; a big
 * search field drops in, results deal in like cards. Picking a track closes
 * it and hands the track back to the story preview.
 *
 * The search state lives in this (always mounted) component so reopening
 * shows your last results instantly; only the panel mounts/unmounts.
 */
function SongSearchOverlay({ open, onClose, onPick, selectedId }: Props) {
  const mounted = useMounted();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<TrackResult[]>([]);
  const [isMock, setIsMock] = useState(false);
  const [offline, setOffline] = useState(false);
  const [searching, setSearching] = useState(false);

  // Debounced search (the catalog needs at least 2 characters)
  useEffect(() => {
    const ctrl = new AbortController();
    const q = query.trim();
    const t = setTimeout(
      async () => {
        if (q.length < 2) {
          setResults([]);
          setIsMock(false);
          setOffline(false);
          return;
        }
        setSearching(true);
        try {
          const r = await fetch(`/api/music/search?q=${encodeURIComponent(q)}`, { signal: ctrl.signal });
          const j = await r.json();
          setResults(j.results ?? []);
          setIsMock(Boolean(j.mock));
          setOffline(false);
        } catch {
          // Aborted (a newer query is on its way) or no connection
          if (!ctrl.signal.aborted) setOffline(true);
        } finally {
          if (!ctrl.signal.aborted) setSearching(false);
        }
      },
      q ? 350 : 0
    );
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [query]);

  // Esc closes; the page behind doesn't scroll
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && closeRef.current();
    window.addEventListener("keydown", k);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", k);
      document.body.style.overflow = prev;
    };
  }, [open]);

  // Portaled to <body>: no transformed / isolated ancestor can trap or un-blur it
  if (!mounted) return null;
  return createPortal(
    <AnimatePresence>
      {open && (
        <Panel
          query={query}
          setQuery={setQuery}
          results={results}
          searching={searching}
          isMock={isMock}
          offline={offline}
          selectedId={selectedId}
          onClose={onClose}
          onPick={onPick}
        />
      )}
    </AnimatePresence>,
    document.body
  );
}

function Panel({
  query,
  setQuery,
  results,
  searching,
  isMock,
  offline,
  selectedId,
  onClose,
  onPick,
}: {
  query: string;
  setQuery: (q: string) => void;
  results: TrackResult[];
  searching: boolean;
  isMock: boolean;
  offline: boolean;
  selectedId: string | null;
  onClose: () => void;
  onPick: (t: TrackResult) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    // After the enter animation has started, so mobile keyboards don't jank it
    const t = setTimeout(() => inputRef.current?.focus(), 60);
    return () => clearTimeout(t);
  }, []);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, pointerEvents: "none", transition: { duration: 0.18 } }}
      transition={{ duration: 0.22 }}
      className="overlay-scrim fixed inset-0 z-[60] flex flex-col overscroll-contain"
      role="dialog"
      aria-modal="true"
      aria-label="Search for a song"
      onClick={onClose}
    >
      <span className="halftone pointer-events-none absolute inset-0 text-edge opacity-[0.12]" aria-hidden />
      <motion.div
        initial={{ y: -40, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: -24, opacity: 0 }}
        transition={{ type: "spring", bounce: 0.25, duration: 0.5 }}
        onClick={(e) => e.stopPropagation()}
        className="relative mx-auto w-full max-w-3xl px-4 pt-[max(16px,env(safe-area-inset-top))] sm:pt-10"
      >
        <div className="mb-3 flex items-center justify-between">
          <span className="stamp">Step 1 · Pick the track</span>
          <button onClick={onClose} aria-label="Close search" className="key h-10 w-10 rounded-full p-0">
            <X size={18} aria-hidden />
          </button>
        </div>
        <form
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            if (results[0]) onPick(results[0]);
          }}
          className="relative"
        >
          <Search size={22} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-white/50" aria-hidden />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Song or artist…"
            enterKeyHint="search"
            aria-label="Search a song or artist"
            className="w-full rounded-2xl border-2 border-ink bg-surface py-4 pr-12 pl-13 font-display text-2xl tracking-wide uppercase shadow-[5px_5px_0_var(--shadow-ink)] outline-none placeholder:text-white/35 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-edge sm:text-3xl"
          />
          {searching && (
            <Loader2 size={20} className="absolute right-4 top-1/2 -translate-y-1/2 animate-spin text-white/60" aria-hidden />
          )}
        </form>
        {offline ? (
          <p className="mt-2 text-xs text-white/50">Can&apos;t reach song search. Check your connection and try again.</p>
        ) : (
          isMock && (
            <p className="mt-2 text-xs text-white/50">
              Song search is having a moment, so here are a few demo tracks. Try again shortly for any song.
            </p>
          )
        )}
      </motion.div>

      <div
        className="no-scrollbar relative mx-auto mt-4 w-full max-w-3xl flex-1 overflow-y-auto px-4 pb-[max(24px,env(safe-area-inset-bottom))]"
        onClick={(e) => e.stopPropagation()}
      >
        {results.length === 0 && !searching ? (
          <p className="py-16 text-center font-display text-2xl uppercase text-white/40">
            {query.trim().length >= 2 && !offline ? "Nothing found. Try another name." : "Type to search any song."}
          </p>
        ) : (
          <ul className="grid gap-3 pb-4 sm:grid-cols-2" aria-busy={searching}>
            {results.map((t, i) => {
              const id = trackId(t);
              const on = selectedId === id;
              return (
                <motion.li
                  key={id}
                  initial={{ opacity: 0, y: 24, rotate: i % 2 ? 1.5 : -1.5 }}
                  animate={{ opacity: 1, y: 0, rotate: 0 }}
                  transition={{ type: "spring", bounce: 0.3, duration: 0.45, delay: Math.min(i, 10) * 0.035 }}
                >
                  <button
                    onClick={() => onPick(t)}
                    aria-pressed={on}
                    className={`card-hover flex w-full items-center gap-3 rounded-2xl border-2 border-ink p-2.5 text-left shadow-[4px_4px_0_var(--shadow-ink)] ${
                      on ? "bg-edge text-on-edge" : "bg-surface"
                    }`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={t.thumbnail}
                      alt=""
                      loading="lazy"
                      className="h-16 w-16 shrink-0 rounded-xl border-2 border-ink object-cover"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-bold">{t.title}</p>
                      <p className={`truncate text-sm ${on ? "opacity-80" : "text-white/55"}`}>{t.artist}</p>
                    </div>
                    {on ? (
                      <Check size={20} className="shrink-0" aria-hidden />
                    ) : (
                      <span className="shrink-0 text-xs tabular-nums text-white/45">
                        {t.durationSec ? fmtTime(t.durationSec) : ""}
                      </span>
                    )}
                  </button>
                </motion.li>
              );
            })}
          </ul>
        )}
      </div>
    </motion.div>
  );
}

export default memo(SongSearchOverlay);
