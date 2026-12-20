"use client";

import { useEffect, useRef } from "react";
import type { Player, Room, Submission, Vote } from "@/types/game";
import { advanceFromSubmission, finishRound } from "@/lib/actions";

interface Args {
  room: Room | null;
  players: Player[];
  submissions: Submission[];
  votes: Vote[];
  enabled: boolean;
}

/**
 * Runs only in the HOST's browser. It is the referee: it moves the game forward
 * when everyone has locked in / voted, or when the submission timer runs out.
 */
export function useHostAutomation({
  room,
  players,
  submissions,
  votes,
  enabled,
}: Args) {
  const latest = useRef({ room, players, submissions, votes });
  const lastFire = useRef({ key: "", at: 0 });

  useEffect(() => {
    latest.current = { room, players, submissions, votes };
  });

  useEffect(() => {
    if (!enabled) return;

    const tick = () => {
      const cur = latest.current;
      const r = cur.room;
      if (!r || cur.players.length === 0) return;

      const subs = cur.submissions.filter((s) => s.round === r.round);
      const vs = cur.votes.filter((v) => v.round === r.round);
      let action: (() => Promise<void>) | null = null;

      if (r.phase === "SUBMISSION") {
        const timeUp =
          r.phase_ends_at !== null &&
          Date.now() >= new Date(r.phase_ends_at).getTime();
        const allIn = cur.players.every((p) =>
          subs.some((s) => s.player_id === p.id)
        );
        if (timeUp || allIn) {
          action = () => advanceFromSubmission(r, cur.players, subs);
        }
      } else if (r.phase === "VOTING") {
        // Everyone who has at least one OTHER player's story to vote on must vote
        const required = cur.players.filter((p) =>
          subs.some((s) => s.player_id !== p.id)
        );
        const allVoted = required.every((p) =>
          vs.some((v) => v.voter_id === p.id)
        );
        if (allVoted) action = () => finishRound(r, cur.players, subs, vs);
      }

      if (!action) return;
      const key = `${r.phase}:${r.round}:${r.image_url}`;
      const now = Date.now();
      // Don't spam the same action; retry only if it seems stuck
      if (lastFire.current.key === key && now - lastFire.current.at < 4000) return;
      lastFire.current = { key, at: now };
      action().catch(() => {});
    };

    const id = setInterval(tick, 700);
    return () => clearInterval(id);
  }, [enabled]);
}