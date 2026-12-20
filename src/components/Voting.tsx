"use client";

import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Heart, Loader2, Lock, SkipForward } from "lucide-react";
import { lookOf, type Player, type Rating, type Room, type Submission } from "@/types/game";
import { advanceStory, rateStory } from "@/lib/actions";
import { useReactions } from "@/hooks/useReactions";
import { toast } from "sonner";
import StoryPlayer from "./StoryPlayer";
import PlayerList from "./PlayerList";
import HeartRating from "./HeartRating";
import { FloatingReactions, ReactionBar } from "./Reactions";

interface Props {
  room: Room;
  me: Player;
  players: Player[];
  submissions: Submission[];
  ratings: Rating[];
  isHost: boolean;
}

/**
 * Stories play one at a time, in the same order for everyone
 * (room.story_order / room.current_story_index). Everyone except the author
 * rates 1-10 hearts; once all active raters are in, the host moves on.
 * Scores stay hidden until GAME_OVER.
 */
export default function Voting({ room, me, players, submissions, ratings, isHost }: Props) {
  const stories = useMemo(
    () =>
      room.story_order
        .map((id) => submissions.find((s) => s.id === id))
        .filter((s): s is Submission => Boolean(s)),
    [room.story_order, submissions]
  );
  const idx = Math.min(room.current_story_index, Math.max(0, room.story_order.length - 1));
  const current = submissions.find((s) => s.id === room.story_order[idx]);
  const { layerRef, send } = useReactions(room.code, true);

  // Warm the browser cache with the next story's photo so the switch is instant
  const nextImage = submissions.find((s) => s.id === room.story_order[idx + 1])?.image_url;
  useEffect(() => {
    if (!nextImage) return;
    const img = new Image();
    img.decoding = "async";
    img.src = nextImage;
  }, [nextImage]);

  // Stable props so the memoized player doesn't re-render on unrelated updates
  const track = useMemo(
    () =>
      current
        ? {
            videoId: current.video_id,
            title: current.title,
            artist: current.artist,
            thumbnail: current.thumbnail,
          }
        : null,
    [current]
  );
  const look = useMemo(() => (current ? lookOf(current) : undefined), [current]);
  const overlay = useMemo(() => <FloatingReactions layerRef={layerRef} />, [layerRef]);

  const isMine = current?.player_id === me.id;
  const author = players.find((p) => p.id === current?.player_id);
  const storyRatings = ratings.filter((r) => r.submission_id === current?.id);
  const myRating = storyRatings.find((r) => r.rater_id === me.id);
  const raterIds = new Set(storyRatings.map((r) => r.rater_id));
  const eligible = players.filter((p) => p.active && p.id !== current?.player_id);
  const ratedCount = eligible.filter((p) => raterIds.has(p.id)).length;

  // Pending pick is per story: switching stories resets it
  const [pick, setPick] = useState<{ story: string; hearts: number } | null>(null);
  const pending = pick && pick.story === current?.id ? pick.hearts : null;
  const [busy, setBusy] = useState(false);

  const lockIn = async () => {
    if (!current || isMine || !pending) return;
    setBusy(true);
    try {
      await rateStory(room, current, me.id, pending);
      toast.success(`Rating locked in · ${pending} ❤`, { id: "rating" });
    } catch (e) {
      toast.error((e as Error).message, { id: "rating" });
    } finally {
      setBusy(false);
    }
  };

  if (!current) {
    return <p className="py-20 text-center text-white/60">Loading stories…</p>;
  }

  const label = isMine
    ? "Your Story"
    : room.settings.anonymous
    ? "Anonymous Story"
    : `${author?.name ?? "Player"}'s Story`;

  return (
    <div className="grid gap-6 md:grid-cols-[minmax(0,420px)_1fr]">
      <div className="flex flex-col items-center gap-3">
        <StoryPlayer
          imageUrl={current.image_url ?? room.image_url}
          track={track}
          startSec={current.start_sec}
          snippetSec={room.settings.snippetSeconds}
          label={label}
          sublabel={`Story ${idx + 1} of ${stories.length}`}
          segments={room.story_order.length}
          activeIndex={idx}
          look={look}
          overlay={overlay}
        />
        <div className="w-full max-w-[380px]">
          <ReactionBar onReact={send} />
        </div>
      </div>

      <div className="flex flex-col gap-4">
        <div>
          <p className="kicker tabular-nums text-white/55">
            Round {room.round} of {room.settings.rounds}
          </p>
          <h2 className="display display-skew text-3xl">
            Story {idx + 1} of {stories.length}
          </h2>
          <p className="text-sm text-white/50">
            The snippet loops. Tap ↻ on the story to replay it from the start.
          </p>
        </div>

        <motion.div
          key={current.id}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="glass flex flex-col items-center gap-4 rounded-3xl p-5 text-center"
        >
          {isMine ? (
            <>
              <Heart className="text-pink-400" />
              <p className="text-lg font-bold">Your Story</p>
              <p className="text-sm text-white/60">Waiting for friends to rate…</p>
            </>
          ) : myRating ? (
            <>
              <span className="flex items-center gap-2 text-emerald-300">
                <Lock size={16} /> <span className="font-semibold">Rating locked in</span>
              </span>
              <p className="flex items-center gap-1.5 text-sm text-white/70">
                You gave <Heart size={14} className="text-pink-400" fill="currentColor" />
                <span className="font-bold tabular-nums text-white">{myRating.hearts}</span>
                . Keep vibing while the others rate.
              </p>
            </>
          ) : (
            <>
              <p className="text-sm font-semibold text-white/80">How hard does this story go?</p>
              <HeartRating
                value={pending}
                onChange={(h) => setPick({ story: current.id, hearts: h })}
                disabled={busy}
              />
              <button
                onClick={lockIn}
                disabled={!pending || busy}
                className="btn-primary flex w-full items-center justify-center gap-2 rounded-2xl py-3.5 text-base font-semibold disabled:opacity-40"
              >
                {busy ? <Loader2 size={18} className="animate-spin" /> : <Lock size={18} />}
                Lock rating
              </button>
            </>
          )}
          <p className="text-xs text-white/40">Scores stay secret until the final reveal 🤫</p>
        </motion.div>


        <div>
          <div className="mb-2 flex items-center justify-between text-sm">
            <span className="font-semibold text-white/70">
              {ratedCount} / {eligible.length} rated
            </span>
            {isHost && (
              <button
                onClick={() => void advanceStory(room)}
                className="flex items-center gap-1 text-xs text-white/50 hover:text-white"
              >
                <SkipForward size={12} /> Next story now
              </button>
            )}
          </div>
          {/* In anonymous mode the list would give the author away (they never rate) */}
          {!room.settings.anonymous && (
            <PlayerList
              players={eligible}
              hostId={room.host_id}
              meId={me.id}
              doneIds={raterIds}
            />
          )}
        </div>
      </div>
    </div>
  );
}
