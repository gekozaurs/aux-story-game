"use client";

import { memo, useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, Heart, Loader2, Lock, SkipForward } from "lucide-react";
import { lookOf, type Player, type Rating, type Room, type Submission } from "@/types/game";
import { displayUrl } from "@/lib/pinterest";
import { advanceStory, rateStory } from "@/lib/actions";
import { useReactions } from "@/hooks/useReactions";
import { toast } from "sonner";
import StoryPlayer, { playerTrackOf, type PlayerTrack } from "./StoryPlayer";
import HeartRating from "./HeartRating";
import { FloatingReactions, ReactionBar } from "./Reactions";
import MagneticButton from "./game/MagneticButton";
import ReadyDeck from "./game/ReadyDeck";
import RoundWinnerReveal from "./game/RoundWinnerReveal";
import VoterCount from "./game/VoterCount";

interface Props {
  room: Room;
  me: Player;
  players: Player[];
  submissions: Submission[];
  ratings: Rating[];
  isHost: boolean;
}

/**
 * Synchronized Focus Rating.
 *
 * Everyone watches and rates the SAME story at the SAME time. The order is not
 * decided here: when submissions close, the host writes `room.story_order`
 * (a deterministic shuffle seeded by room code + round) and
 * `room.current_story_index` to the room row. Every client just renders
 * `story_order[current_story_index]`; only the host moves the index on
 * (`advanceStory`, or automatically once everyone eligible has rated).
 *
 * One story is on stage at a time, enlarged, and its track auto-plays as soon
 * as it becomes current (with a themed one-tap fallback if the browser blocks
 * autoplay). Scores stay hidden until the reveal.
 */
export default function Voting({ room, me, players, submissions, ratings, isHost }: Props) {
  const order = room.story_order;
  const total = order.length;
  const idx = Math.min(room.current_story_index, Math.max(0, total - 1));
  const current = submissions.find((s) => s.id === order[idx]);
  const { layerRef, send } = useReactions(room.code, true);

  // Warm the browser cache with the next story's photo so the switch is instant
  const nextImage = submissions.find((s) => s.id === order[idx + 1])?.image_url;
  useEffect(() => {
    if (!nextImage) return;
    const img = new Image();
    img.decoding = "async";
    img.src = displayUrl(nextImage); // the size StoryImage shows
  }, [nextImage]);

  const track = useMemo<PlayerTrack | null>(() => (current ? playerTrackOf(current) : null), [current]);
  const look = useMemo(() => (current ? lookOf(current) : undefined), [current]);
  const overlay = useMemo(() => <FloatingReactions layerRef={layerRef} />, [layerRef]);
  // Beside the card on wide screens (no scrolling to react), under it on phones
  const reactionRail = useMemo(() => <ReactionBar onReact={send} />, [send]);

  const isMine = current?.player_id === me.id;
  const author = players.find((p) => p.id === current?.player_id);
  const storyRatings = useMemo(
    () => ratings.filter((r) => r.submission_id === current?.id),
    [ratings, current?.id]
  );
  const myRating = storyRatings.find((r) => r.rater_id === me.id);
  const raterIds = useMemo(() => new Set(storyRatings.map((r) => r.rater_id)), [storyRatings]);
  const eligible = useMemo(
    () => players.filter((p) => p.active && p.id !== current?.player_id),
    [players, current?.player_id]
  );
  // Same rule as the host automation: distinct raters who are still eligible,
  // so duplicate rows, reconnects or a kicked player can't read 6/5.
  const votedCount = useMemo(
    () => eligible.filter((p) => raterIds.has(p.id)).length,
    [eligible, raterIds]
  );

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

  const cur = current.id;
  const label = isMine
    ? "Your Story"
    : room.settings.anonymous
    ? "Anonymous Story"
    : `${author?.name ?? "Player"}'s Story`;

  return (
    <div className="grid items-start gap-x-8 gap-y-5 md:grid-cols-[minmax(0,1fr)_minmax(0,var(--panel-w))]">
      {/* HUD header */}
      <header className="flex flex-wrap items-end justify-between gap-3 md:col-span-2">
        <div className="min-w-0">
          <p className="kicker tabular-nums text-white/55">
            Round {room.round} of {room.settings.rounds} · Focus rating
          </p>
          <h2
            className="display display-skew print-shadow text-4xl tabular-nums sm:text-5xl"
            aria-live="polite"
          >
            Story{" "}
            <span className="relative inline-grid overflow-hidden align-bottom">
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.span
                  key={idx}
                  initial={{ y: "100%", opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  exit={{ y: "-100%", opacity: 0 }}
                  transition={{ type: "spring", bounce: 0.3, duration: 0.45 }}
                  className="inline-block"
                >
                  {idx + 1}
                </motion.span>
              </AnimatePresence>
            </span>
            <span className="text-white/40"> of {total}</span>
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <VoterCount voted={votedCount} eligible={eligible.length} />
          <RoundWinnerReveal
            room={room}
            me={me}
            players={players}
            submissions={submissions}
            ratings={ratings}
            isHost={isHost}
          />
          {isHost && (
            <button onClick={() => void advanceStory(room)} className="key px-3 py-1.5 text-sm">
              <SkipForward size={14} aria-hidden /> Next story
            </button>
          )}
        </div>
      </header>

      {/* Stage: the one story everyone is watching right now */}
      <section className="stage relative flex flex-col items-center gap-3 md:row-span-3">
        <StoryPlayer
          autoPlay
          transitionKey={cur}
          imageUrl={current.image_url ?? room.image_url}
          track={track}
          startSec={current.start_sec}
          snippetSec={room.settings.snippetSeconds}
          label={label}
          sublabel={`Story ${idx + 1} of ${total}`}
          segments={total}
          activeIndex={idx}
          look={look}
          overlay={overlay}
          rail={reactionRail}
          saveCode={room.code}
        />
      </section>

      {/* Synced progress: done / now / up next */}
      <StepRow total={total} index={idx} />

      {/* Rating card */}
      <motion.section
        key={cur}
        initial={{ opacity: 0, y: 16, rotate: -1 }}
        animate={{ opacity: 1, y: 0, rotate: 0 }}
        transition={{ type: "spring", bounce: 0.3, duration: 0.5 }}
        className="glass relative flex flex-col items-center gap-4 overflow-hidden rounded-3xl p-5 text-center"
      >
        {isMine ? (
          <>
            <Heart className="text-pink-400" aria-hidden />
            <p className="display text-2xl">Your story</p>
            <p className="text-sm text-white/60">Sit back while your friends rate it…</p>
          </>
        ) : myRating ? (
          <>
            <span className="stamp-slam stamp stamp-glow text-base">
              <Lock size={14} aria-hidden /> Locked in
            </span>
            <p className="flex items-center gap-1.5 text-sm text-white/70">
              You gave <Heart size={14} className="text-pink-400" fill="currentColor" aria-hidden />
              <span className="font-bold tabular-nums text-white">{myRating.hearts}</span>. Keep vibing.
            </p>
          </>
        ) : (
          <>
            <p className="display text-2xl">How hard does it go?</p>
            <HeartRating
              value={pending}
              onChange={(h) => setPick({ story: cur, hearts: h })}
              disabled={busy}
            />
            <MagneticButton
              onClick={lockIn}
              disabled={!pending || busy}
              className="flex w-full items-center justify-center gap-2 rounded-2xl py-3.5 text-lg"
            >
              {busy ? <Loader2 size={18} className="animate-spin" aria-hidden /> : <Lock size={18} aria-hidden />}
              Lock rating
            </MagneticButton>
          </>
        )}
        <p className="text-xs text-white/40">Scores stay secret until the final reveal 🤫</p>
      </motion.section>

      {/* In anonymous mode the list would give the author away (they never rate) */}
      {!room.settings.anonymous && (
        <ReadyDeck players={eligible} doneIds={raterIds} hostId={room.host_id} meId={me.id} label="Rated" />
      )}
    </div>
  );
}

/** One puck per story in the shared order: rated ✓ / on now / up next */
const StepRow = memo(function StepRow({ total, index }: { total: number; index: number }) {
  return (
    <section className="chip flex flex-col gap-2.5 rounded-2xl p-3" aria-label="Story progress">
      <div className="flex items-center justify-between gap-3">
        <span className="kicker text-white/60">Everyone&apos;s on</span>
        <span className="display text-xl tabular-nums">
          {index + 1}
          <span className="text-white/40">/{total}</span>
        </span>
      </div>
      <ol className="flex flex-wrap items-center gap-2">
        {Array.from({ length: total }, (_, i) => {
          const state = i < index ? "done" : i === index ? "now" : "next";
          return (
            <li
              key={i}
              aria-current={state === "now" ? "step" : undefined}
              aria-label={`Story ${i + 1}: ${state === "done" ? "rated" : state === "now" ? "now playing" : "up next"}`}
              className="relative flex h-9 w-9 items-center justify-center"
            >
              {state === "now" && (
                <motion.span
                  layoutId="focus-step"
                  transition={{ type: "spring", bounce: 0.3, duration: 0.5 }}
                  className="absolute inset-0 rounded-full border-2 border-ink bg-edge shadow-[3px_3px_0_var(--shadow-ink)]"
                />
              )}
              <span
                className={`relative flex h-full w-full items-center justify-center rounded-full text-sm font-black tabular-nums transition-[opacity,transform] duration-300 ${
                  state === "done"
                    ? "border-2 border-ink bg-ink text-paper"
                    : state === "now"
                    ? "scale-110 text-on-edge"
                    : "border-2 border-dashed border-line text-white/45"
                }`}
              >
                {state === "done" ? <Check size={15} strokeWidth={3} aria-hidden /> : i + 1}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
});
