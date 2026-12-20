"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Heart, SkipForward } from "lucide-react";
import type { Player, Room, Submission, Vote } from "@/types/game";
import { castVote, finishRound } from "@/lib/actions";
import { seededOrder } from "@/lib/utils";
import StoryPlayer from "./StoryPlayer";
import PlayerList from "./PlayerList";

interface Props {
  room: Room;
  me: Player;
  players: Player[];
  submissions: Submission[];
  votes: Vote[];
  isHost: boolean;
}

export default function Voting({
  room,
  me,
  players,
  submissions,
  votes,
  isHost,
}: Props) {
  const roundSubs = useMemo(
    () => submissions.filter((s) => s.round === room.round),
    [submissions, room.round]
  );
  const stories = useMemo(
    () => seededOrder(roundSubs, `${room.code}-${room.round}`),
    [roundSubs, room.code, room.round]
  );
  const roundVotes = votes.filter((v) => v.round === room.round);
  const votedIds = new Set(roundVotes.map((v) => v.voter_id));
  const myVote = roundVotes.find((v) => v.voter_id === me.id);

  const n = stories.length;
  const [idx, setIdx] = useState(0);
  const safeIdx = Math.min(idx, Math.max(0, n - 1));
  const current = stories[safeIdx];
  const isMine = current?.player_id === me.id;
  const votedThis = myVote?.submission_id === current?.id;
  const touchX = useRef<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const go = (d: number) => setIdx((i) => Math.min(n - 1, Math.max(0, i + d)));

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") setIdx((i) => Math.min(n - 1, i + 1));
      if (e.key === "ArrowLeft") setIdx((i) => Math.max(0, i - 1));
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [n]);

  const vote = async () => {
    if (!current || isMine) return;
    setBusy(true);
    setError(null);
    try {
      await castVote(room, me.id, current.id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!current) {
    return <p className="py-20 text-center text-white/60">Loading stories...</p>;
  }

  return (
    <div className="grid gap-6 md:grid-cols-[minmax(0,420px)_1fr]">
      <div className="flex flex-col items-center gap-4">
        <div
          className="flex items-center gap-2 sm:gap-4"
          onTouchStart={(e) => {
            touchX.current = e.touches[0].clientX;
          }}
          onTouchEnd={(e) => {
            if (touchX.current === null) return;
            const dx = e.changedTouches[0].clientX - touchX.current;
            touchX.current = null;
            if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
          }}
        >
          <button
            onClick={() => go(-1)}
            disabled={safeIdx === 0}
            aria-label="Previous story"
            className="glass hidden rounded-full p-2 transition hover:bg-white/10 disabled:opacity-30 sm:block"
          >
            <ChevronLeft />
          </button>
          <div>
            <StoryPlayer
              imageUrl={room.image_url}
              track={{
                videoId: current.video_id,
                title: current.title,
                artist: current.artist,
                thumbnail: current.thumbnail,
              }}
              startSec={current.start_sec}
              snippetSec={room.settings.snippetSeconds}
              label="Anonymous Story"
              segments={n}
              activeIndex={safeIdx}
            />
          </div>
          <button
            onClick={() => go(1)}
            disabled={safeIdx === n - 1}
            aria-label="Next story"
            className="glass hidden rounded-full p-2 transition hover:bg-white/10 disabled:opacity-30 sm:block"
          >
            <ChevronRight />
          </button>
        </div>

        <div className="flex items-center gap-3 sm:hidden">
          <button
            onClick={() => go(-1)}
            disabled={safeIdx === 0}
            className="glass rounded-full p-2 disabled:opacity-30"
            aria-label="Previous story"
          >
            <ChevronLeft size={18} />
          </button>
          <span className="text-sm text-white/60">Swipe or tap the arrows</span>
          <button
            onClick={() => go(1)}
            disabled={safeIdx === n - 1}
            className="glass rounded-full p-2 disabled:opacity-30"
            aria-label="Next story"
          >
            <ChevronRight size={18} />
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-4">
        <div>
          <p className="text-xs uppercase tracking-widest text-white/50">
            Round {room.round} of {room.settings.rounds}
          </p>
          <h2 className="text-xl font-semibold">
            Story {safeIdx + 1} of {n}
          </h2>
        </div>

        <button
          onClick={vote}
          disabled={busy || isMine}
          className={`flex items-center justify-center gap-2 rounded-2xl py-4 text-base font-bold shadow-xl transition disabled:opacity-60 ${
            votedThis ? "bg-emerald-500/20 text-emerald-300" : "ig-gradient hover:brightness-110"
          }`}
        >
          <Heart size={18} fill={votedThis ? "currentColor" : "none"} />
          {isMine
            ? "This is your story (no self-votes)"
            : votedThis
            ? "Your vote"
            : myVote
            ? `Change vote to Story ${safeIdx + 1}`
            : `Vote for Story ${safeIdx + 1}`}
        </button>
        {error && (
          <p className="rounded-xl bg-red-500/15 px-4 py-2 text-sm text-red-300">{error}</p>
        )}

        <div className="flex flex-wrap gap-2">
          {stories.map((s, i) => (
            <button
              key={s.id}
              onClick={() => setIdx(i)}
              className={`flex h-9 min-w-9 items-center justify-center gap-1 rounded-full px-3 text-sm transition ${
                i === safeIdx ? "bg-white text-black" : "bg-white/10 text-white/70 hover:bg-white/20"
              }`}
            >
              {i + 1}
              {myVote?.submission_id === s.id && <Heart size={11} fill="currentColor" />}
            </button>
          ))}
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between text-sm">
            <span className="font-semibold text-white/70">
              {players.filter((p) => votedIds.has(p.id)).length} / {players.length} voted
            </span>
            {isHost && (
              <button
                onClick={() => void finishRound(room, players, roundSubs, roundVotes)}
                className="flex items-center gap-1 text-xs text-white/50 hover:text-white"
              >
                <SkipForward size={12} /> End voting now
              </button>
            )}
          </div>
          <PlayerList
            players={players}
            hostId={room.host_id}
            meId={me.id}
            doneIds={votedIds}
          />
        </div>
      </div>
    </div>
  );
}