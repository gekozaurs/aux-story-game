"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { Crown, Heart, Loader2, RotateCcw } from "lucide-react";
import { lookOf, type Player, type Rating, type Room, type Submission } from "@/types/game";
import { playAgain } from "@/lib/actions";
import { computeResults, type Standing } from "@/lib/stats";
import { initials } from "@/lib/utils";
import StoryPlayer, { playerTrackOf } from "./StoryPlayer";
import RoundWinners from "./RoundWinners";
import MagneticButton from "./game/MagneticButton";

interface Props {
  room: Room;
  me: Player;
  players: Player[];
  submissions: Submission[];
  ratings: Rating[];
  isHost: boolean;
}

function Avatar({ p, size = 28 }: { p: Player | undefined; size?: number }) {
  return (
    <div
      className="flex shrink-0 items-center justify-center rounded-full font-bold text-white ring-2 ring-black/30"
      style={{ background: p?.color ?? "#555", width: `${size / 16}rem`, height: `${size / 16}rem`, fontSize: `${size / 40}rem` }}
      title={p?.name}
    >
      {initials(p?.name ?? "?")}
    </div>
  );
}

const PODIUM_STYLE: Record<number, { height: string; color: string; delay: number }> = {
  1: { height: "h-40", color: "bg-edge text-on-edge border-2 border-ink shadow-[4px_4px_0_var(--shadow-ink)]", delay: 0.9 },
  2: { height: "h-28", color: "bg-surface text-white/80 border-2 border-ink", delay: 0.5 },
  3: { height: "h-20", color: "bg-surface text-white/80 border-2 border-ink", delay: 0.2 },
};

/** Superlatives cascade in with shrinking gaps (a wave, not a metronome), all within ~250ms */
const SUPERLATIVE_DELAY = [0, 0.06, 0.11, 0.15, 0.18, 0.21, 0.23];

const ordinal = (n: number) => (n === 1 ? "1st" : n === 2 ? "2nd" : n === 3 ? "3rd" : `${n}th`);

export default function GameOver({ room, me, players, submissions, ratings, isHost }: Props) {
  const { stories, standings, superlatives } = useMemo(
    () => computeResults(players, submissions, ratings),
    [players, submissions, ratings]
  );
  const [busy, setBusy] = useState(false);
  const [sel, setSel] = useState(0);
  const current = stories[sel] ?? stories[0];
  const sub = current?.sub;
  // Stable objects, so the memoized StoryPlayer can skip renders
  const track = useMemo(() => (sub ? playerTrackOf(sub) : null), [sub]);
  const look = useMemo(() => (sub ? lookOf(sub) : undefined), [sub]);
  const playerRef = useRef<HTMLElement>(null);

  // A tap on a round winner loads that story into the big player below
  const watch = useCallback(
    (id: string) => {
      const i = stories.findIndex((s) => s.sub.id === id);
      if (i < 0) return;
      setSel(i);
      playerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    },
    [stories]
  );

  // Confetti burst on arrival
  useEffect(() => {
    let stop = false;
    (async () => {
      const confetti = (await import("canvas-confetti")).default;
      const end = Date.now() + 2500;
      const frame = () => {
        if (stop) return;
        confetti({ particleCount: 4, angle: 60, spread: 60, origin: { x: 0 } });
        confetti({ particleCount: 4, angle: 120, spread: 60, origin: { x: 1 } });
        if (Date.now() < end) requestAnimationFrame(frame);
      };
      frame();
    })();
    return () => {
      stop = true;
    };
  }, []);

  // Podium groups (ties share a step). Shown as 2nd, 1st, 3rd.
  const groups = new Map<number, Standing[]>();
  for (const s of standings) {
    if (s.place > 3) continue;
    groups.set(s.place, [...(groups.get(s.place) ?? []), s]);
  }
  const podium = [2, 1, 3].map((place) => ({ place, group: groups.get(place) ?? [] }));
  const champs = groups.get(1) ?? [];

  const again = async () => {
    setBusy(true);
    try {
      await playAgain(room);
    } catch {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col items-center gap-10">
      <div className="text-center">
        <h2 className="display display-skew print-shadow text-5xl sm:text-6xl">The big reveal</h2>
        <p className="mt-1 text-white/60">
          {champs.length > 1
            ? `${champs.map((c) => c.player.name).join(" & ")} share 1st place!`
            : champs.length === 1
            ? `${champs[0].player.name} ran the aux`
            : "Final standings"}
        </p>
        {room.ended_reason && (
          <p className="mx-auto mt-3 max-w-sm rounded-xl bg-white/10 px-4 py-2 text-sm text-white/70">
            {room.ended_reason}
          </p>
        )}
      </div>

      {/* Podium */}
      <div className="flex items-end justify-center gap-3">
        {podium.map(({ place, group }) => {
          const st = PODIUM_STYLE[place];
          if (!group.length) return <div key={place} className="w-24 sm:w-32" />;
          return (
            <motion.div
              key={place}
              initial={{ opacity: 0, y: 40 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: st.delay, type: "spring" }}
              className="flex w-24 flex-col items-center gap-2 sm:w-36"
            >
              {place === 1 && <Crown className="text-yellow-300" />}
              <div className="flex -space-x-3">
                {group.map((g) => (
                  <Avatar key={g.player.id} p={g.player} size={group.length > 2 ? 40 : 56} />
                ))}
              </div>
              <p className="max-w-full truncate text-center text-sm font-semibold">
                {group.map((g) => g.player.name).join(" & ")}
              </p>
              <p className="flex items-center gap-1 text-xs tabular-nums text-white/70">
                <Heart size={12} className="text-pink-400" fill="currentColor" />
                {group[0].hearts}
              </p>
              <div
                className={`flex w-full items-start justify-center rounded-t-xl ${st.color} ${st.height} pt-2 font-display text-3xl tabular-nums`}
              >
                {place}
              </div>
            </motion.div>
          );
        })}
      </div>

      {/* Full standings */}
      <ul className="glass w-full max-w-md rounded-2xl p-3 uw:max-w-2xl" aria-label="Final standings">
        {standings.map((s, i) => (
          <motion.li
            key={s.player.id}
            initial={{ opacity: 0, x: -24 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ type: "spring", bounce: 0.3, duration: 0.5, delay: 1.1 + i * 0.06 }}
            className="flex items-center gap-3 px-2 py-1.5 text-sm"
          >
            <span className="w-8 text-white/40">{ordinal(s.place)}</span>
            <Avatar p={s.player} size={24} />
            <span className="flex-1 truncate">
              {s.player.name}
              {s.player.id === me.id && <span className="ml-1 text-xs text-white/50">(you)</span>}
            </span>
            <span className="flex items-center gap-1 font-bold tabular-nums">
              <Heart size={12} className="text-pink-400" fill="currentColor" />
              {s.hearts}
            </span>
          </motion.li>
        ))}
      </ul>

      {/* Highest-hearts story of each round */}
      <RoundWinners stories={stories} onWatch={watch} />

      {/* Superlatives */}
      {superlatives.length > 0 && (
        <section className="w-full max-w-3xl uw:max-w-5xl">
          <h3 className="mb-3 text-center display text-xl tracking-wide text-white">
            Superlatives
          </h3>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {superlatives.map((s, i) => (
              <motion.div
                key={s.key}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 1 + (SUPERLATIVE_DELAY[i] ?? 0.25), type: "spring", bounce: 0, duration: 0.45 }}
                className="glass flex flex-col gap-2 rounded-2xl p-4"
              >
                <div className="flex items-center gap-2">
                  <span className="text-2xl">{s.emoji}</span>
                  <span className="font-bold">{s.title}</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="flex -space-x-2">
                    {s.winners.map((w) => (
                      <Avatar key={w.id} p={w} size={26} />
                    ))}
                  </div>
                  <span className="truncate text-sm font-semibold">
                    {s.winners.map((w) => w.name).join(" & ")}
                  </span>
                </div>
                <p className="text-xs text-white/60">{s.detail}</p>
              </motion.div>
            ))}
          </div>
        </section>
      )}

      {/* Every story with its full breakdown */}
      {current && (
        <section
          ref={playerRef}
          className="grid w-full scroll-mt-20 gap-x-8 gap-y-6 md:grid-cols-[minmax(0,1fr)_minmax(0,max(26.25rem,var(--panel-w)))]"
        >
          <div className="stage flex flex-col items-center">
            <StoryPlayer
              imageUrl={current.sub.image_url}
              track={track}
              startSec={current.sub.start_sec}
              snippetSec={room.settings.snippetSeconds}
              label={`${current.owner?.name ?? "Player"}'s Story`}
              sublabel={`Round ${current.sub.round}`}
              look={look}
              segments={stories.length}
              activeIndex={sel}
            />
          </div>
          <div className="flex min-w-0 flex-col gap-2">
            <h3 className="display text-xl tracking-wide text-white">
              Every story, every heart
            </h3>
            <ul className="no-scrollbar flex max-h-[70dvh] flex-col gap-2 overflow-y-auto overscroll-contain">
              {stories.map((s, i) => (
                <li key={s.sub.id}>
                  <button
                    onClick={() => setSel(i)}
                    aria-pressed={sel === i}
                    className={`card-hover flex w-full flex-col gap-2 rounded-2xl border-2 p-3 text-left ${
                      sel === i
                        ? "border-ink bg-edge/15 shadow-[4px_4px_0_var(--shadow-ink)]"
                        : "border-line bg-surface hover:border-ink"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <Avatar p={s.owner} size={34} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">
                          {s.owner?.name ?? "Player"}
                          <span className="ml-1.5 text-xs font-normal text-white/40">
                            Round {s.sub.round}
                          </span>
                        </p>
                        <p className="truncate text-xs text-white/60">
                          {s.sub.title} · {s.sub.artist}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="flex items-center justify-end gap-1 text-lg font-bold tabular-nums">
                          <Heart size={14} className="text-pink-400" fill="currentColor" />
                          {s.total}
                        </p>
                        <p className="text-[0.6875rem] text-white/50">
                          {s.avg === null ? "no ratings" : `avg ${s.avg.toFixed(1)}`}
                        </p>
                      </div>
                    </div>
                    {s.ratings.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pl-[46px]">
                        {s.ratings.map((r) => {
                          const rater = players.find((p) => p.id === r.rater_id);
                          return (
                            <span
                              key={r.id}
                              className="flex items-center gap-1 rounded-full bg-black/30 px-2 py-0.5 text-[0.6875rem]"
                            >
                              {rater?.name ?? "Player"}
                              <Heart size={10} className="text-pink-400" fill="currentColor" />
                              <span className="font-semibold tabular-nums">{r.hearts}</span>
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      <div className="flex w-full max-w-sm flex-col gap-3">
        {isHost ? (
          <MagneticButton
            onClick={again}
            disabled={busy}
            className="flex items-center justify-center gap-2 rounded-2xl py-4 text-xl"
          >
            {busy ? <Loader2 size={20} className="animate-spin" aria-hidden /> : <RotateCcw size={20} aria-hidden />}
            Play again
          </MagneticButton>
        ) : (
          <p className="text-center text-sm text-white/50">
            Waiting for the host to start another game…
          </p>
        )}
        <Link href="/" className="text-center text-sm text-white/50 hover:text-white">
          Back to home
        </Link>
      </div>
    </div>
  );
}
