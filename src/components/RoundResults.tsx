"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { EyeOff, Loader2 } from "lucide-react";
import {
  lookOf,
  type Player,
  type Room,
  type RoomBoard,
  type Submission,
} from "@/types/game";
import { nextRound } from "@/lib/actions";
import { initials } from "@/lib/utils";
import StoryPlayer from "./StoryPlayer";

interface Props {
  room: Room;
  me: Player;
  players: Player[];
  submissions: Submission[];
  boards: RoomBoard[];
  isHost: boolean;
}

/** Between rounds: replay this round's stories. Hearts stay hidden until GAME_OVER. */
export default function RoundResults({
  room,
  me,
  players,
  submissions,
  boards,
  isHost,
}: Props) {
  const roundSubs = submissions.filter((s) => s.round === room.round);
  const ordered = [
    ...room.story_order
      .map((id) => roundSubs.find((s) => s.id === id))
      .filter((s): s is Submission => Boolean(s)),
    ...roundSubs.filter((s) => !room.story_order.includes(s.id)),
  ];

  const [sel, setSel] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = ordered[sel] ?? ordered[0];
  const last = room.round >= room.settings.rounds;
  const anon = room.settings.anonymous;

  const nameOf = (s: Submission) =>
    s.player_id === me.id
      ? "You"
      : anon
      ? "Anonymous"
      : players.find((p) => p.id === s.player_id)?.name ?? "Player";

  const next = async () => {
    setBusy(true);
    setError(null);
    try {
      await nextRound(room, { boards, players });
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
            imageUrl={current.image_url ?? room.image_url}
            track={{
              videoId: current.video_id,
              title: current.title,
              artist: current.artist,
              thumbnail: current.thumbnail,
            }}
            startSec={current.start_sec}
            snippetSec={room.settings.snippetSeconds}
            label={
              current.player_id === me.id
                ? "Your Story"
                : anon
                ? "Anonymous Story"
                : `${nameOf(current)}'s Story`
            }
            look={lookOf(current)}
            segments={ordered.length}
            activeIndex={sel}
          />
        ) : (
          <div className="glass flex h-64 w-full items-center justify-center rounded-3xl text-white/60">
            Nobody submitted a song this round.
          </div>
        )}
      </div>

      <div className="flex min-w-0 flex-col gap-5">
        <div>
          <p className="text-[13px] font-medium tabular-nums text-white/55">
            Round {room.round} of {room.settings.rounds}
          </p>
          <h2 className="display display-skew text-3xl">Round complete</h2>
        </div>

        <div className="glass flex items-center gap-3 rounded-2xl p-4 text-sm text-white/70">
          <EyeOff size={18} className="shrink-0 text-pink-300" />
          Hearts are locked in a vault until the final reveal. No peeking 👀
        </div>

        <ul className="flex flex-col gap-2">
          {ordered.map((s, i) => {
            const owner = players.find((p) => p.id === s.player_id);
            const hidden = anon && s.player_id !== me.id;
            return (
              <motion.li
                key={s.id}
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.15 + i * 0.12 }}
              >
                <button
                  onClick={() => setSel(i)}
                  className={`flex w-full items-center gap-3 rounded-2xl p-3 text-left transition ${
                    sel === i ? "bg-white/15 ring-1 ring-pink-400/60" : "bg-white/5 hover:bg-white/10"
                  }`}
                >
                  <span className="w-5 text-center text-sm text-white/40">{i + 1}</span>
                  <div
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white"
                    style={{ background: hidden ? "#444" : owner?.color ?? "#555" }}
                  >
                    {hidden ? "?" : initials(owner?.name ?? "?")}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{nameOf(s)}</p>
                    <p className="truncate text-xs text-white/60">
                      {s.title} · {s.artist}
                    </p>
                  </div>
                </button>
              </motion.li>
            );
          })}
        </ul>

        {error && (
          <p className="rounded-xl bg-red-500/15 px-4 py-2 text-sm text-red-300">{error}</p>
        )}

        {isHost ? (
          <button
            onClick={next}
            disabled={busy}
            className="btn-primary flex items-center justify-center gap-2 rounded-2xl py-4 text-base font-semibold disabled:opacity-60"
          >
            {busy && <Loader2 size={18} className="animate-spin" />}
            {last ? "Reveal the results" : "Next round"}
          </button>
        ) : (
          <p className="text-center text-sm text-white/50">Waiting for the host…</p>
        )}
      </div>
    </div>
  );
}
