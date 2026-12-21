"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { Crown, Eye, Heart, Megaphone, X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { roundWinners } from "./roundWinners";
import type { Player, Rating, Room, Submission } from "@/types/game";
import StoryThumb from "@/components/StoryThumb";
import MagneticButton from "./MagneticButton";
import { useMounted } from "./useMounted";

interface Props {
  room: Room;
  me: Player;
  players: Player[];
  submissions: Submission[];
  ratings: Rating[];
  isHost: boolean;
}

interface Reveal {
  round: number;
  ids: string[];
}

/**
 * Host-only "Round winner" control.
 *
 * 1. The host peeks privately (hearts visible to them only).
 * 2. "Reveal to everyone" broadcasts just the winning story ids over Supabase
 *    Realtime (nothing written to the database). Every client then shows a
 *    celebratory card built from its own data, WITHOUT heart counts, so
 *    scores stay secret until the final reveal. Anonymous rooms show the song,
 *    not the author.
 */
function RoundWinnerReveal({ room, me, players, submissions, ratings, isHost }: Props) {
  const roundSubs = useMemo(() => submissions.filter((s) => s.round === room.round), [submissions, room.round]);
  const roundRatings = useMemo(() => ratings.filter((r) => r.round === room.round), [ratings, room.round]);
  const { winners, ratedCount } = useMemo(
    () => roundWinners(players, roundSubs, roundRatings),
    [players, roundSubs, roundRatings]
  );

  const [peek, setPeek] = useState(false);
  const [reveal, setReveal] = useState<Reveal | null>(null);
  const channel = useRef<RealtimeChannel | null>(null);
  const closePeek = useCallback(() => setPeek(false), []);
  const closeReveal = useCallback(() => setReveal(null), []);

  useEffect(() => {
    const ch = supabase
      .channel(`reveal-${room.code}`, { config: { broadcast: { self: false } } })
      .on("broadcast", { event: "round-winner" }, ({ payload }) => {
        const p = payload as Reveal | undefined;
        if (p && Array.isArray(p.ids) && typeof p.round === "number") setReveal({ round: p.round, ids: p.ids });
      })
      .subscribe();
    channel.current = ch;
    return () => {
      channel.current = null;
      supabase.removeChannel(ch);
    };
  }, [room.code]);

  const broadcast = useCallback(() => {
    const payload: Reveal = { round: room.round, ids: winners.map((w) => w.sub.id) };
    setPeek(false);
    setReveal(payload);
    void channel.current?.send({ type: "broadcast", event: "round-winner", payload });
  }, [room.round, winners]);

  const revealed = useMemo(
    () =>
      reveal && reveal.round === room.round
        ? reveal.ids.map((id) => roundSubs.find((s) => s.id === id)).filter((s): s is Submission => Boolean(s))
        : [],
    [reveal, room.round, roundSubs]
  );

  const anon = room.settings.anonymous;
  const nameOf = (s: Submission) => {
    if (s.player_id === me.id) return "You";
    if (anon) return `Story ${room.story_order.indexOf(s.id) + 1 || "?"}`;
    return players.find((p) => p.id === s.player_id)?.name ?? "Player";
  };

  return (
    <>
      {isHost && (
        <button onClick={() => setPeek(true)} className="key px-3 py-1.5 text-sm" title="Host only">
          <Crown size={15} aria-hidden /> Round winner
        </button>
      )}

      {/* Host's private peek (portaled so no ancestor transform traps it) */}
      <Portal>
      <AnimatePresence>
        {peek && (
          <Sheet onClose={closePeek} label="Round winner, host only">
            <div className="flex items-center justify-between">
              <span className="stamp stamp-ink">
                <Eye size={12} aria-hidden /> Host eyes only
              </span>
              <CloseBtn onClick={closePeek} />
            </div>
            <h3 className="display display-skew mt-4 text-4xl">Round {room.round} winner</h3>
            {room.phase === "VOTING" && (
              <p className="mt-1 text-sm text-white/60">
                Live standings so far · {ratedCount} rating{ratedCount === 1 ? "" : "s"} in
              </p>
            )}
            {winners.length === 0 ? (
              <p className="mt-6 rounded-xl border-2 border-dashed border-line p-5 text-center text-sm text-white/60">
                No ratings yet. Check back once people start rating.
              </p>
            ) : (
              <>
                {winners.length > 1 && <p className="stamp mt-4">{winners.length}-way tie</p>}
                <ul className="mt-4 flex flex-col gap-2">
                  {winners.map((w) => (
                    <li key={w.sub.id} className="chip flex items-center gap-3 rounded-2xl p-2.5">
                      <StoryThumb sub={w.sub} width={44} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold">{w.owner?.name ?? "Player"}</p>
                        <p className="truncate text-xs text-white/60">
                          {w.sub.title} · {w.sub.artist}
                        </p>
                      </div>
                      <p className="flex shrink-0 items-center gap-1 font-display text-2xl tabular-nums">
                        <Heart size={15} className="text-pink-400" fill="currentColor" aria-hidden />
                        {w.total}
                      </p>
                    </li>
                  ))}
                </ul>
                <MagneticButton
                  onClick={broadcast}
                  className="mt-5 flex w-full items-center justify-center gap-2 rounded-2xl py-3.5 text-lg"
                >
                  <Megaphone size={18} aria-hidden /> Reveal to everyone
                </MagneticButton>
                <p className="mt-2 text-center text-xs text-white/50">
                  Everyone sees who won, never the heart counts.
                </p>
              </>
            )}
          </Sheet>
        )}
      </AnimatePresence>

      </Portal>

      {/* Celebration for everyone */}
      <Portal>
      <AnimatePresence>
        {revealed.length > 0 && (
          <Celebration key={revealed.map((s) => s.id).join()} onClose={closeReveal}>
            <span className="stamp stamp-glow text-sm">
              <Crown size={14} aria-hidden /> Round {room.round}
            </span>
            <h3 className="display display-skew print-shadow mt-3 text-5xl sm:text-6xl">
              {revealed.length > 1 ? "It's a tie!" : "Winner!"}
            </h3>
            <div className="mt-5 flex items-center justify-center">
              {revealed.slice(0, 3).map((s, i, arr) => (
                <motion.div
                  key={s.id}
                  initial={{ opacity: 0, y: 40, rotate: 0, scale: 0.8 }}
                  animate={{ opacity: 1, y: 0, rotate: (i - (arr.length - 1) / 2) * 7, scale: 1 }}
                  transition={{ type: "spring", bounce: 0.35, duration: 0.7, delay: 0.25 + i * 0.12 }}
                  style={{ marginLeft: i ? -24 : 0, zIndex: 3 - i }}
                  className="rounded-2xl border-2 border-ink shadow-[5px_5px_0_var(--shadow-ink)]"
                >
                  <StoryThumb sub={s} width={arr.length > 1 ? 110 : 150} />
                </motion.div>
              ))}
            </div>
            <ul className="mt-5 flex flex-col gap-1">
              {revealed.map((s) => (
                <li key={s.id} className="text-center">
                  <p className="display text-2xl">{nameOf(s)}</p>
                  <p className="truncate text-sm text-white/65">
                    {s.title} · {s.artist}
                  </p>
                </li>
              ))}
            </ul>
            <p className="mt-4 text-xs text-white/50">Hearts stay in the vault until the final reveal 🤫</p>
          </Celebration>
        )}
      </AnimatePresence>
      </Portal>
    </>
  );
}

function Portal({ children }: { children: React.ReactNode }) {
  const mounted = useMounted();
  return mounted ? createPortal(children, document.body) : null;
}

function CloseBtn({ onClick }: { onClick: () => void }) {
  return (
    <button onClick={onClick} aria-label="Close" className="key h-9 w-9 rounded-full p-0">
      <X size={16} aria-hidden />
    </button>
  );
}

function useEscape(onClose: () => void) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
}

function Sheet({ children, onClose, label }: { children: React.ReactNode; onClose: () => void; label: string }) {
  useEscape(onClose);
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, pointerEvents: "none" }}
      onClick={onClose}
      className="overlay-scrim fixed inset-0 z-[60] flex items-end justify-center sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label={label}
    >
      <motion.div
        initial={{ y: 60, opacity: 0, rotate: -1.5 }}
        animate={{ y: 0, opacity: 1, rotate: 0 }}
        exit={{ y: 40, opacity: 0 }}
        transition={{ type: "spring", bounce: 0.2, duration: 0.45 }}
        onClick={(e) => e.stopPropagation()}
        className="glass w-full max-w-md rounded-t-3xl p-6 pb-[max(24px,env(safe-area-inset-bottom))] sm:rounded-3xl"
      >
        {children}
      </motion.div>
    </motion.div>
  );
}

function Celebration({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  useEscape(onClose);
  useEffect(() => {
    let stop = false;
    void import("canvas-confetti").then(({ default: confetti }) => {
      if (stop) return;
      const colors = ["#f2687c", "#fff6c4", "#fbeedd", "#e3402a"];
      confetti({ particleCount: 90, spread: 80, origin: { y: 0.55 }, colors, zIndex: 70 });
      setTimeout(() => !stop && confetti({ particleCount: 50, spread: 120, origin: { y: 0.4 }, colors, zIndex: 70 }), 260);
    });
    const t = setTimeout(onClose, 9000);
    return () => {
      stop = true;
      clearTimeout(t);
    };
  }, [onClose]);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, pointerEvents: "none" }}
      onClick={onClose}
      className="overlay-scrim fixed inset-0 z-[60] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Round winner"
    >
      <motion.div
        initial={{ scale: 0.6, rotate: -8, opacity: 0 }}
        animate={{ scale: 1, rotate: -1.5, opacity: 1 }}
        exit={{ scale: 0.9, opacity: 0 }}
        transition={{ type: "spring", bounce: 0.4, duration: 0.6 }}
        onClick={(e) => e.stopPropagation()}
        className="glass relative w-full max-w-sm rounded-3xl p-6 text-center"
      >
        <span className="halftone pointer-events-none absolute inset-0 rounded-3xl text-edge opacity-20" aria-hidden />
        <div className="relative flex flex-col items-center">
          {children}
          <MagneticButton onClick={onClose} className="mt-5 w-full rounded-2xl py-3 text-lg">
            Let&apos;s go
          </MagneticButton>
        </div>
      </motion.div>
    </motion.div>
  );
}

export default memo(RoundWinnerReveal);
