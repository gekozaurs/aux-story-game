"use client";

import { useEffect, useRef } from "react";
import type { Player, Rating, Room, RoomBoard, Submission } from "@/types/game";
import {
  advanceFromSubmission,
  advanceStory,
  endGame,
  rerollImage,
  setPlayerActive,
  skipMissingStory,
} from "@/lib/actions";
import { skipThreshold } from "@/lib/utils";

/** How long someone can be disconnected before they count as "left" */
const PLAYER_GRACE_MS = 15_000;
/** A story nobody can rate (e.g. solo test) plays once, then moves on */
const UNRATED_STORY_PAD_MS = 2_000;
/** After the submission timer ends, before advancing without everyone in */
const SUBMIT_GRACE_MS = 2_500;

interface Args {
  room: Room | null;
  players: Player[];
  submissions: Submission[];
  ratings: Rating[];
  boards: RoomBoard[];
  /** Connected player ids from presence (null until synced) */
  online: Set<string> | null;
  enabled: boolean;
}

/**
 * Runs only in the HOST's browser. It is the referee: it moves the game forward
 * when everyone has locked in / rated, applies photo-skip votes, marks players
 * who disconnected as away, and ends the game if too few players are left.
 */
export function useHostAutomation({
  room,
  players,
  submissions,
  ratings,
  boards,
  online,
  enabled,
}: Args) {
  const latest = useRef({ room, players, submissions, ratings, boards, online });
  const lastFire = useRef({ key: "", at: 0 });
  const offlineSince = useRef(new Map<string, number>());
  const lastActiveCount = useRef<number | null>(null);

  useEffect(() => {
    latest.current = { room, players, submissions, ratings, boards, online };
  });

  useEffect(() => {
    if (!enabled) {
      lastActiveCount.current = null;
      return;
    }

    const tick = () => {
      const cur = latest.current;
      const r = cur.room;
      if (!r || cur.players.length === 0) return;
      const now = Date.now();

      // 1. Disconnected past the grace window -> mark as away (data is kept)
      if (cur.online) {
        for (const p of cur.players) {
          if (!p.active || cur.online.has(p.id)) {
            offlineSince.current.delete(p.id);
            continue;
          }
          const since = offlineSince.current.get(p.id);
          if (since === undefined) offlineSince.current.set(p.id, now);
          else if (now - since > PLAYER_GRACE_MS) {
            offlineSince.current.delete(p.id);
            setPlayerActive(p.id, false).catch(() => {});
          }
        }
      }

      const active = cur.players.filter((p) => p.active);
      const inGame = r.phase === "SUBMISSION" || r.phase === "VOTING" || r.phase === "ROUND_RESULTS";

      // 2. Down to one player mid-game -> end it instead of leaving them stuck
      const prev = lastActiveCount.current;
      lastActiveCount.current = active.length;
      let action: (() => Promise<void>) | null = null;
      if (inGame && prev !== null && prev >= 2 && active.length < 2) {
        action = () => endGame(r, "Not enough players left, so the game ended early.");
      }

      const subs = cur.submissions.filter((s) => s.round === r.round);

      if (!action && r.phase === "SUBMISSION") {
        // Players auto-lock their last-opened song ~1.5s before the deadline;
        // wait a short grace past it so those last-second locks arrive
        // before advanceFromSubmission reads the picks. (allIn still
        // advances immediately.)
        const timeUp =
          r.phase_ends_at !== null &&
          now >= new Date(r.phase_ends_at).getTime() + SUBMIT_GRACE_MS;
        const allIn =
          active.length > 0 && active.every((p) => subs.some((s) => s.player_id === p.id));
        const skipVotes = r.skip_votes.filter((id) => active.some((p) => p.id === id)).length;
        const canSkip =
          r.settings.skips !== 0 &&
          (r.settings.skips < 0 || r.skips_used < r.settings.skips);

        if (canSkip && active.length > 0 && skipVotes >= skipThreshold(active.length)) {
          action = () => rerollImage(r, { boards: cur.boards, players: cur.players });
        } else if (timeUp || allIn) {
          const everyone = timeUp ? undefined : active.map((p) => p.id);
          action = () => advanceFromSubmission(r, { everyone });
        }
      } else if (!action && r.phase === "VOTING") {
        const storyId = r.story_order[r.current_story_index];
        const story = subs.find((s) => s.id === storyId);
        if (!story) {
          action = () => skipMissingStory(r, storyId);
        } else {
          const raters = new Set(
            cur.ratings.filter((x) => x.submission_id === story.id).map((x) => x.rater_id)
          );
          const eligible = active.filter((p) => p.id !== story.player_id);
          if (eligible.length === 0) {
            const started = r.story_started_at ? new Date(r.story_started_at).getTime() : now;
            if (now - started > r.settings.snippetSeconds * 1000 + UNRATED_STORY_PAD_MS) {
              action = () => advanceStory(r);
            }
          } else if (eligible.every((p) => raters.has(p.id))) {
            action = () => advanceStory(r);
          }
        }
      }

      if (!action) return;
      const key = `${r.phase}:${r.round}:${r.current_story_index}:${r.image_url}`;
      // Don't spam the same action; retry only if it seems stuck
      if (lastFire.current.key === key && now - lastFire.current.at < 4000) return;
      lastFire.current = { key, at: now };
      action().catch(() => {});
    };

    const id = setInterval(tick, 700);
    return () => clearInterval(id);
  }, [enabled]);
}
