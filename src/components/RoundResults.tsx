"use client";

import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { toast } from "sonner";
import { ArrowRight, Crown, EyeOff, Heart, Loader2, Trophy } from "lucide-react";
import {
  lookOf,
  type Player,
  type Rating,
  type Room,
  type RoomBoard,
  type Submission,
} from "@/types/game";
import { nextRound, prepareImage, updateSettings } from "@/lib/actions";
import { initials } from "@/lib/utils";
import StoryPlayer, { playerTrackOf } from "./StoryPlayer";
import StoryThumb from "./StoryThumb";
import MagneticButton from "./game/MagneticButton";
import RoundCountdown, { useCountdown } from "./game/RoundCountdown";
import { roundWinners } from "./game/roundWinners";

interface Props {
  room: Room;
  me: Player;
  players: Player[];
  submissions: Submission[];
  ratings: Rating[];
  boards: RoomBoard[];
  isHost: boolean;
}

/** Round Complete auto-advances after this long */
const ADVANCE_MS = 6000;
const CONFETTI = ["#f2687c", "#fff6c4", "#fbeedd", "#d63250"];

/** Stops the countdown (the round is already moving on) */
interface CountdownHandle {
  cancel: () => void;
}

/** Owns the ticking state, so the seconds never re-render the story player */
function AutoAdvance({
  ref,
  onExpire,
  ...show
}: {
  ref: React.Ref<CountdownHandle>;
  onExpire: () => void;
  label: string;
  status: string | null;
  overdue: string;
}) {
  const { remaining, cancelled, cancel } = useCountdown(ADVANCE_MS, onExpire);
  useImperativeHandle(ref, () => ({ cancel }), [cancel]);
  return <RoundCountdown remaining={remaining} durationMs={ADVANCE_MS} paused={cancelled} {...show} />;
}

/**
 * Round Complete: the winning story takes the stage and plays right away.
 * The host decides whether the round's hearts leaderboard is shown. After 6s
 * the host's client advances the room (everyone sees the same countdown).
 */
export default function RoundResults({
  room,
  me,
  players,
  submissions,
  ratings,
  boards,
  isHost,
}: Props) {
  const roundSubs = useMemo(() => submissions.filter((s) => s.round === room.round), [submissions, room.round]);
  const roundRatings = useMemo(() => ratings.filter((r) => r.round === room.round), [ratings, room.round]);
  const ordered = useMemo(
    () => [
      ...room.story_order
        .map((id) => roundSubs.find((s) => s.id === id))
        .filter((s): s is Submission => Boolean(s)),
      ...roundSubs.filter((s) => !room.story_order.includes(s.id)),
    ],
    [room.story_order, roundSubs]
  );
  const { winners, ranked } = useMemo(
    () => roundWinners(players, roundSubs, roundRatings),
    [players, roundSubs, roundRatings]
  );

  const noRatings = winners.length === 0;
  const tie = winners.length > 1;
  /** What the stage cycles through: the winner(s), or every story if nobody rated */
  const featured = useMemo(() => (noRatings ? ordered : winners.map((w) => w.sub)), [noRatings, ordered, winners]);
  const winnerTotal = winners[0]?.total ?? 0;

  const [sel, setSel] = useState(0);
  const idx = featured[sel] ? sel : 0;
  const current = featured[idx];
  // Stable objects, so the memoized StoryPlayer can skip renders
  const track = useMemo(() => (current ? playerTrackOf(current) : null), [current]);
  const look = useMemo(() => (current ? lookOf(current) : undefined), [current]);
  const last = room.round >= room.settings.rounds;
  const anon = room.settings.anonymous;
  const showBoard = room.settings.showRoundLeaderboard === true;

  /** Anonymous rooms never name the author (except "You"); the song is always shown. */
  const nameOf = (s: Submission) => {
    if (s.player_id === me.id) return "You";
    if (anon) return `Story ${ordered.findIndex((o) => o.id === s.id) + 1 || "?"}`;
    return players.find((p) => p.id === s.player_id)?.name ?? "Player";
  };

  /* ---------- auto-advance (host's client only) ---------- */
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Single guard shared by the timer and the "Next Round Now" button */
  const advancedRef = useRef(false);
  const latest = useRef({ room, boards, players, isHost });
  useEffect(() => {
    latest.current = { room, boards, players, isHost };
  });

  // Pick the next photo while the winner is on screen, not after the countdown
  useEffect(() => {
    const { room: r, boards: b, players: p } = latest.current;
    if (isHost && !last && r.phase === "ROUND_RESULTS") prepareImage(r, { boards: b, players: p });
  }, [isHost, last]);

  const countdown = useRef<CountdownHandle>(null);
  const [expired, setExpired] = useState(false);
  const advance = useCallback(async () => {
    const { room: r, boards: b, players: p, isHost: host } = latest.current;
    if (!host || advancedRef.current || r.phase !== "ROUND_RESULTS") return;
    advancedRef.current = true;
    countdown.current?.cancel();
    setBusy(true);
    setError(null);
    try {
      await nextRound(r, { boards: b, players: p });
    } catch (e) {
      const msg = (e as Error).message || "Couldn't start the next round";
      advancedRef.current = false;
      setBusy(false);
      setError(msg);
      toast.error(msg);
    }
  }, []);

  const onExpire = () => {
    setExpired(true);
    void advance();
  };

  /* ---------- celebratory confetti, once ---------- */
  const hasWinner = !noRatings;
  useEffect(() => {
    if (!hasWinner) return;
    let stop = false;
    let t: number | undefined;
    void import("canvas-confetti").then(({ default: confetti }) => {
      if (stop) return;
      confetti({ particleCount: 90, spread: 80, origin: { x: 0.35, y: 0.5 }, colors: CONFETTI, zIndex: 70 });
      t = window.setTimeout(() => {
        if (!stop) confetti({ particleCount: 50, spread: 120, origin: { x: 0.35, y: 0.35 }, colors: CONFETTI, zIndex: 70 });
      }, 260);
    });
    return () => {
      stop = true;
      window.clearTimeout(t);
    };
  }, [hasWinner]);

  /* ---------- host leaderboard toggle ---------- */
  const [toggling, setToggling] = useState(false);
  const toggleBoard = async () => {
    if (!isHost || toggling) return;
    setToggling(true);
    try {
      await updateSettings(room.code, { ...room.settings, showRoundLeaderboard: !showBoard });
    } catch (e) {
      toast.error((e as Error).message || "Couldn't update the setting");
    } finally {
      setToggling(false);
    }
  };

  const nextLabel = last ? "Final reveal" : "Next round";
  const status = busy ? (last ? "Revealing…" : "Starting…") : null;
  const overdue = isHost ? (error ? "Tap to retry" : `${nextLabel}…`) : "Waiting for host…";

  const storyLabel = (s: Submission) =>
    s.player_id === me.id ? "Your Story" : anon ? (noRatings ? "Anonymous Story" : "Winning Story") : `${nameOf(s)}'s Story`;

  return (
    <div className="grid items-start gap-x-8 gap-y-6 md:grid-cols-[minmax(0,1fr)_minmax(0,var(--panel-w))]">
      {/* ---------- stage: the winning story ---------- */}
      <div className="stage flex min-w-0 flex-col items-center gap-4">
        {current ? (
          <motion.div
            className="relative w-full"
            initial={{ opacity: 0, y: 30, rotate: -2, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, rotate: 0, scale: 1 }}
            transition={{ type: "spring", bounce: 0.35, duration: 0.7 }}
          >
            <div className="mb-3 flex flex-wrap justify-center gap-2">
              {noRatings ? (
                <span className="stamp stamp-ink stamp-slam">No ratings this round</span>
              ) : (
                <>
                  <span className="stamp stamp-glow stamp-slam text-sm">
                    <Crown size={14} aria-hidden /> {tie ? "Co-winners" : "Winner"}
                  </span>
                  {tie && (
                    <span className="stamp stamp-slam" style={{ animationDelay: "160ms" }}>
                      {winners.length}-way tie
                    </span>
                  )}
                </>
              )}
            </div>
            <StoryPlayer
              key={current.id}
              autoPlay
              imageUrl={current.image_url ?? room.image_url}
              track={track}
              startSec={current.start_sec}
              snippetSec={room.settings.snippetSeconds}
              label={storyLabel(current)}
              sublabel={`Round ${room.round}`}
              look={look}
              segments={featured.length}
              activeIndex={idx}
            />
          </motion.div>
        ) : (
          <div className="glass flex h-64 w-full items-center justify-center rounded-3xl text-white/60">
            Nobody submitted a song this round.
          </div>
        )}

        {/* Tie / no-ratings switcher: fanned thumbs */}
        {featured.length > 1 && (
          <div className="flex items-end justify-center pt-2" role="group" aria-label="Switch story">
            {featured.map((s, i, arr) => {
              const on = s.id === current?.id;
              return (
                <motion.button
                  key={s.id}
                  onClick={() => setSel(i)}
                  aria-pressed={on}
                  aria-label={`${nameOf(s)}: ${s.title}`}
                  initial={{ opacity: 0, y: 30 }}
                  animate={{
                    opacity: 1,
                    y: on ? -10 : 0,
                    rotate: (i - (arr.length - 1) / 2) * 6,
                    scale: on ? 1.06 : 1,
                  }}
                  transition={{ type: "spring", bounce: 0.35, duration: 0.5, delay: 0.3 + i * 0.06 }}
                  style={{ marginLeft: i ? -14 : 0, zIndex: on ? 20 : 10 - i }}
                  className={`relative rounded-2xl border-2 ${
                    on ? "border-glow shadow-[5px_5px_0_var(--shadow-ink)]" : "border-ink shadow-[3px_3px_0_var(--shadow-ink)]"
                  }`}
                >
                  <StoryThumb sub={s} width={arr.length > 4 ? 52 : 64} />
                </motion.button>
              );
            })}
          </div>
        )}
      </div>

      {/* ---------- HUD ---------- */}
      <div className="flex min-w-0 flex-col gap-5">
        <div>
          <p className="kicker tabular-nums text-white/55">
            Round {room.round} of {room.settings.rounds}
          </p>
          <h2 className="display display-skew print-shadow text-4xl sm:text-5xl">Round complete</h2>
        </div>

        {/* Winner card */}
        {current && (
          <motion.div
            className="glass relative overflow-hidden rounded-3xl p-4"
            initial={{ opacity: 0, x: 30, rotate: 2 }}
            animate={{ opacity: 1, x: 0, rotate: -1 }}
            transition={{ type: "spring", bounce: 0.3, duration: 0.55, delay: 0.15 }}
          >
            <span className="halftone pointer-events-none absolute inset-0 text-edge opacity-15" aria-hidden />
            <div className="relative flex items-center gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-2 border-ink bg-edge text-on-edge shadow-[3px_3px_0_var(--shadow-ink)]">
                {noRatings ? <Trophy size={20} aria-hidden /> : <Crown size={20} aria-hidden />}
              </span>
              <div className="min-w-0 flex-1">
                <p className="kicker text-white/55">
                  {noRatings ? "Now playing" : tie ? `Co-winner ${idx + 1} of ${winners.length}` : "Round winner"}
                </p>
                <p className="display truncate text-2xl">{nameOf(current)}</p>
                <p className="truncate text-sm text-white/65">
                  {current.title} · {current.artist}
                </p>
              </div>
              {showBoard && !noRatings && (
                <p className="flex shrink-0 items-center gap-1 font-display text-3xl tabular-nums">
                  <Heart size={18} className="text-pink-400" fill="currentColor" aria-hidden />
                  {winnerTotal}
                </p>
              )}
            </div>
          </motion.div>
        )}

        {/* Host switch */}
        {isHost && (
          <button
            role="switch"
            aria-checked={showBoard}
            onClick={toggleBoard}
            disabled={toggling}
            className="chip flex items-center justify-between gap-3 rounded-2xl p-3 text-left"
          >
            <span className="min-w-0">
              <span className="block text-sm font-bold">Show leaderboard</span>
              <span className="block text-xs text-white/55">Everyone sees this round&apos;s hearts</span>
            </span>
            <span
              className={`relative h-7 w-12 shrink-0 rounded-full border-2 border-ink transition-colors duration-200 ${
                showBoard ? "bg-edge" : "bg-surface"
              }`}
              aria-hidden
            >
              <motion.span
                className="absolute top-0.5 h-5 w-5 rounded-full border-2 border-ink bg-glow shadow-[0_2px_0_var(--shadow-ink)]"
                animate={{ x: showBoard ? 22 : 2 }}
                transition={{ type: "spring", bounce: 0.35, duration: 0.35 }}
              />
            </span>
          </button>
        )}

        {/* Leaderboard (host toggle) */}
        <AnimatePresence initial={false} mode="wait">
          {showBoard ? (
            <motion.ol
              key="board"
              className="flex flex-col gap-2"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2 }}
              aria-label="Round leaderboard"
            >
              {ranked.map((r, i) => {
                const hidden = anon && r.sub.player_id !== me.id;
                const top = !noRatings && r.place === 1;
                return (
                  <motion.li
                    key={r.sub.id}
                    initial={{ opacity: 0, x: 30, rotate: 2 }}
                    animate={{ opacity: 1, x: 0, rotate: 0 }}
                    transition={{ type: "spring", bounce: 0.3, duration: 0.5, delay: 0.1 + i * 0.07 }}
                  >
                    <button
                      onClick={() => {
                        const at = featured.findIndex((s) => s.id === r.sub.id);
                        if (at >= 0) setSel(at);
                      }}
                      className={`card-hover flex w-full items-center gap-3 rounded-2xl border-2 p-2.5 text-left ${
                        top ? "border-ink bg-edge/15 shadow-[4px_4px_0_var(--shadow-ink)]" : "border-line bg-surface"
                      }`}
                    >
                      <span className="w-6 text-center font-display text-xl tabular-nums">{r.place}</span>
                      <div
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white"
                        style={{ background: hidden ? "#444" : r.owner?.color ?? "#555" }}
                      >
                        {hidden ? "?" : initials(r.owner?.name ?? "?")}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">{nameOf(r.sub)}</p>
                        <p className="truncate text-xs text-white/60">
                          {r.sub.title} · {r.sub.artist}
                        </p>
                      </div>
                      <p className="flex shrink-0 items-center gap-1 font-display text-xl tabular-nums">
                        <Heart size={14} className="text-pink-400" fill="currentColor" aria-hidden />
                        {r.total}
                      </p>
                    </button>
                  </motion.li>
                );
              })}
            </motion.ol>
          ) : (
            <motion.div
              key="vault"
              className="chip flex items-center gap-3 rounded-2xl p-4 text-sm text-white/70"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2 }}
            >
              <EyeOff size={18} className="shrink-0 text-pink-300" aria-hidden />
              Hearts stay in the vault until the final reveal 🤫
            </motion.div>
          )}
        </AnimatePresence>

        <AutoAdvance ref={countdown} onExpire={onExpire} label={nextLabel} status={status} overdue={overdue} />

        {error && <p className="rounded-xl bg-red-500/15 px-4 py-2 text-sm text-red-300">{error}</p>}

        {isHost ? (
          <MagneticButton
            onClick={() => void advance()}
            disabled={busy}
            className="flex items-center justify-center gap-2 rounded-2xl py-4 text-xl"
          >
            {busy ? (
              <Loader2 size={20} className="animate-spin" aria-hidden />
            ) : last ? (
              <Trophy size={20} aria-hidden />
            ) : null}
            {last ? "Final reveal now" : "Next round now"}
            {!busy && !last && <ArrowRight size={20} aria-hidden />}
          </MagneticButton>
        ) : (
          <p className="game-blink kicker text-center text-white/50">
            {expired ? "● Waiting for the host…" : "● Host can skip ahead"}
          </p>
        )}
      </div>
    </div>
  );
}
