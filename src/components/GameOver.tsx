"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { ChevronLeft, ChevronRight, Crown, Loader2, RotateCcw } from "lucide-react";
import type { Player, Room } from "@/types/game";
import { playAgain } from "@/lib/actions";
import { initials } from "@/lib/utils";
import StoryPlayer from "./StoryPlayer";

interface Props {
  room: Room;
  me: Player;
  players: Player[];
  isHost: boolean;
}

export default function GameOver({ room, players, isHost }: Props) {
  const ranked = [...players].sort((a, b) => b.score - a.score);
  const [busy, setBusy] = useState(false);
  const [recapIdx, setRecapIdx] = useState(0);
  const history = room.history;
  const h = history[Math.min(recapIdx, Math.max(0, history.length - 1))];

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

  // Podium order: 2nd, 1st, 3rd
  const podium = [
    { p: ranked[1], place: 2, height: "h-28", color: "from-slate-300 to-slate-500" },
    { p: ranked[0], place: 1, height: "h-40", color: "from-yellow-300 to-amber-500" },
    { p: ranked[2], place: 3, height: "h-20", color: "from-orange-300 to-orange-600" },
  ];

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
        <h2 className="ig-text text-4xl font-black">Game over</h2>
        <p className="mt-1 text-white/60">Final standings</p>
      </div>

      <div className="flex items-end justify-center gap-3">
        {podium.map(({ p, place, height, color }) =>
          p ? (
            <motion.div
              key={place}
              initial={{ opacity: 0, y: 40 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: place === 1 ? 0.9 : place === 2 ? 0.5 : 0.2, type: "spring" }}
              className="flex w-24 flex-col items-center gap-2 sm:w-32"
            >
              {place === 1 && <Crown className="text-yellow-300" />}
              <div
                className="flex h-14 w-14 items-center justify-center rounded-full text-lg font-bold text-white ring-2 ring-white/30"
                style={{ background: p.color }}
              >
                {initials(p.name)}
              </div>
              <p className="max-w-full truncate text-sm font-semibold">{p.name}</p>
              <p className="text-xs tabular-nums text-white/60">{p.score} pts</p>
              <div
                className={`flex w-full items-start justify-center rounded-t-2xl bg-gradient-to-b ${color} ${height} pt-2 text-2xl font-black text-black/70`}
              >
                {place}
              </div>
            </motion.div>
          ) : (
            <div key={place} className="w-24 sm:w-32" />
          )
        )}
      </div>

      {ranked.length > 3 && (
        <ul className="glass w-full max-w-md rounded-2xl p-3">
          {ranked.slice(3).map((p, i) => (
            <li key={p.id} className="flex items-center gap-3 px-2 py-1.5 text-sm">
              <span className="w-5 text-white/40">{i + 4}</span>
              <span className="flex-1 truncate">{p.name}</span>
              <span className="tabular-nums text-white/60">{p.score}</span>
            </li>
          ))}
        </ul>
      )}

      {h && (
        <div className="flex flex-col items-center gap-3">
          <h3 className="text-sm font-semibold uppercase tracking-widest text-white/50">
            Winning stories
          </h3>
          <div className="flex items-center gap-3">
            <button
              onClick={() => setRecapIdx((i) => Math.max(0, i - 1))}
              disabled={recapIdx === 0}
              aria-label="Previous"
              className="glass rounded-full p-2 disabled:opacity-30"
            >
              <ChevronLeft />
            </button>
            <div>
              <StoryPlayer
                imageUrl={h.image_url}
                track={{
                  videoId: h.video_id,
                  title: h.title,
                  artist: h.artist,
                  thumbnail: h.thumbnail,
                }}
                startSec={h.start_sec}
                snippetSec={h.snippet_seconds}
                label={`${h.winner_name}'s Story`}
                sublabel={`Round ${h.round}`}
                segments={history.length}
                activeIndex={Math.min(recapIdx, history.length - 1)}
              />
            </div>
            <button
              onClick={() => setRecapIdx((i) => Math.min(history.length - 1, i + 1))}
              disabled={recapIdx >= history.length - 1}
              aria-label="Next"
              className="glass rounded-full p-2 disabled:opacity-30"
            >
              <ChevronRight />
            </button>
          </div>
        </div>
      )}

      <div className="flex w-full max-w-sm flex-col gap-3">
        {isHost ? (
          <button
            onClick={again}
            disabled={busy}
            className="ig-gradient flex items-center justify-center gap-2 rounded-2xl py-4 text-base font-bold shadow-xl transition hover:brightness-110 disabled:opacity-60"
          >
            {busy ? <Loader2 size={18} className="animate-spin" /> : <RotateCcw size={18} />}
            Play again
          </button>
        ) : (
          <p className="text-center text-sm text-white/50">
            Waiting for the host to start another game...
          </p>
        )}
        <Link href="/" className="text-center text-sm text-white/50 hover:text-white">
          Back to home
        </Link>
      </div>
    </div>
  );
}