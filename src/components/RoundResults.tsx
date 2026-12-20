"use client";

import { useEffect, useState } from "react";
import { animate, motion } from "framer-motion";
import { Loader2, Trophy } from "lucide-react";
import {
  POINTS_PER_VOTE,
  type Player,
  type Room,
  type Submission,
  type Vote,
} from "@/types/game";
import { nextRound } from "@/lib/actions";
import { initials } from "@/lib/utils";
import StoryPlayer from "./StoryPlayer";

function CountUp({ from, to }: { from: number; to: number }) {
  const [n, setN] = useState(from);
  useEffect(() => {
    const c = animate(from, to, {
      duration: 1,
      ease: "easeOut",
      onUpdate: (v) => setN(Math.round(v)),
    });
    return () => c.stop();
  }, [from, to]);
  return <>{n}</>;
}

function Avatar({ p, size = 28 }: { p: Player | undefined; size?: number }) {
  return (
    <div
      className="flex shrink-0 items-center justify-center rounded-full font-bold text-white"
      style={{
        background: p?.color ?? "#555",
        width: size,
        height: size,
        fontSize: size * 0.4,
      }}
      title={p?.name}
    >
      {initials(p?.name ?? "?")}
    </div>
  );
}

interface Props {
  room: Room;
  me: Player;
  players: Player[];
  submissions: Submission[];
  votes: Vote[];
  isHost: boolean;
}

export default function RoundResults({
  room,
  me,
  players,
  submissions,
  votes,
  isHost,
}: Props) {
  const subs = submissions.filter((s) => s.round === room.round);
  const rv = votes.filter((v) => v.round === room.round);

  const rows = subs
    .map((s) => {
      const voters = rv
        .filter((v) => v.submission_id === s.id && v.voter_id !== s.player_id)
        .map((v) => players.find((p) => p.id === v.voter_id))
        .filter((p): p is Player => Boolean(p));
      return {
        sub: s,
        owner: players.find((p) => p.id === s.player_id),
        voters,
        count: voters.length,
      };
    })
    .sort(
      (a, b) =>
        b.count - a.count || a.sub.created_at.localeCompare(b.sub.created_at)
    );

  const gained = new Map(rows.map((r) => [r.sub.player_id, r.count * POINTS_PER_VOTE]));
  const board = [...players].sort((a, b) => b.score - a.score);

  const [sel, setSel] = useState(0);
  const [showBoard, setShowBoard] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = rows[sel] ?? rows[0];
  const last = room.round >= room.settings.rounds;

  // Let the reveal play out before animating the leaderboard
  useEffect(() => {
    const t = setTimeout(() => setShowBoard(true), 2600);
    return () => clearTimeout(t);
  }, []);

  const next = async () => {
    setBusy(true);
    setError(null);
    try {
      await nextRound(room);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-6 md:grid-cols-[minmax(0,380px)_1fr]">
      <div className="flex flex-col items-center gap-3">
        {current ? (
          <StoryPlayer
            imageUrl={room.image_url}
            track={{
              videoId: current.sub.video_id,
              title: current.sub.title,
              artist: current.sub.artist,
              thumbnail: current.sub.thumbnail,
            }}
            startSec={current.sub.start_sec}
            snippetSec={room.settings.snippetSeconds}
            label={`${current.owner?.name ?? "Player"}'s Story`}
            sublabel={`${current.count} vote${current.count === 1 ? "" : "s"}`}
          />
        ) : (
          <div className="glass flex h-64 w-full items-center justify-center rounded-3xl text-white/60">
            Nobody submitted a song this round.
          </div>
        )}
        <p className="text-xs text-white/40">Tap a result to hear it again</p>
      </div>

      <div className="flex min-w-0 flex-col gap-5">
        <div>
          <p className="text-xs uppercase tracking-widest text-white/50">
            Round {room.round} of {room.settings.rounds}
          </p>
          <h2 className="text-xl font-semibold">Results</h2>
        </div>

        <ul className="flex flex-col gap-2">
          {rows.map((r, i) => (
            <motion.li
              key={r.sub.id}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.4 + i * 0.35 }}
            >
              <button
                onClick={() => setSel(i)}
                className={`flex w-full items-center gap-3 rounded-2xl p-3 text-left transition ${
                  sel === i ? "bg-white/15 ring-1 ring-pink-400/60" : "bg-white/5 hover:bg-white/10"
                }`}
              >
                <div className="flex w-6 justify-center">
                  {i === 0 && r.count > 0 ? (
                    <Trophy size={18} className="text-yellow-300" />
                  ) : (
                    <span className="text-sm text-white/40">{i + 1}</span>
                  )}
                </div>
                <Avatar p={r.owner} size={36} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">
                    {r.owner?.name ?? "Player"}
                    {r.owner?.id === me.id && (
                      <span className="ml-1.5 text-xs font-normal text-white/50">(you)</span>
                    )}
                  </p>
                  <p className="truncate text-xs text-white/60">
                    {r.sub.title} · {r.sub.artist}
                  </p>
                  {r.voters.length > 0 && (
                    <div className="mt-1.5 flex -space-x-1.5">
                      {r.voters.map((v) => (
                        <Avatar key={v.id} p={v} size={20} />
                      ))}
                    </div>
                  )}
                </div>
                <div className="text-right">
                  <p className="text-lg font-bold tabular-nums">{r.count}</p>
                  <p className="text-[11px] text-emerald-300">
                    +{r.count * POINTS_PER_VOTE}
                  </p>
                </div>
              </button>
            </motion.li>
          ))}
        </ul>

        {showBoard && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            className="glass rounded-3xl p-4"
          >
            <h3 className="mb-3 text-sm font-semibold text-white/70">Leaderboard</h3>
            <ul className="flex flex-col gap-2">
              {board.map((p, i) => {
                const delta = gained.get(p.id) ?? 0;
                return (
                  <motion.li
                    layout
                    key={p.id}
                    className="flex items-center gap-3 rounded-xl bg-white/5 px-3 py-2"
                  >
                    <span className="w-5 text-center text-sm text-white/40">{i + 1}</span>
                    <Avatar p={p} size={30} />
                    <span className="flex-1 truncate text-sm font-medium">{p.name}</span>
                    {delta > 0 && (
                      <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-xs font-semibold text-emerald-300">
                        +{delta}
                      </span>
                    )}
                    <span className="w-14 text-right font-bold tabular-nums">
                      <CountUp from={Math.max(0, p.score - delta)} to={p.score} />
                    </span>
                  </motion.li>
                );
              })}
            </ul>
          </motion.div>
        )}

        {error && (
          <p className="rounded-xl bg-red-500/15 px-4 py-2 text-sm text-red-300">{error}</p>
        )}

        {isHost ? (
          <button
            onClick={next}
            disabled={busy}
            className="ig-gradient flex items-center justify-center gap-2 rounded-2xl py-4 text-base font-bold shadow-xl transition hover:brightness-110 disabled:opacity-60"
          >
            {busy && <Loader2 size={18} className="animate-spin" />}
            {last ? "See final results" : "Next round"}
          </button>
        ) : (
          <p className="text-center text-sm text-white/50">Waiting for the host...</p>
        )}
      </div>
    </div>
  );
}