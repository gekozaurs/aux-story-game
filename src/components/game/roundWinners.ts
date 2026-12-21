import { computeResults, type StoryScore } from "@/lib/stats";
import type { Player, Rating, Submission } from "@/types/game";

export interface RoundRank extends StoryScore {
  /** Competition ranking: ties share a place (1, 1, 3) */
  place: number;
}

/**
 * One round's outcome from that round's submissions + ratings.
 * Winner = highest total hearts (valid ratings only, see `computeResults`);
 * ties are all winners. `ranked` lists every story, best first.
 */
export function roundWinners(players: Player[], subs: Submission[], ratings: Rating[]) {
  const { stories } = computeResults(players, subs, ratings);
  const ratedCount = stories.reduce((n, s) => n + s.ratings.length, 0);
  const sorted = [...stories].sort(
    (a, b) => b.total - a.total || b.ratings.length - a.ratings.length || a.sub.id.localeCompare(b.sub.id)
  );
  const ranked: RoundRank[] = sorted.map((s) => ({
    ...s,
    place: 1 + sorted.filter((o) => o.total > s.total).length,
  }));
  const rated = stories.filter((s) => s.ratings.length > 0);
  if (!rated.length) return { winners: [] as StoryScore[], ratedCount, stories, ranked };
  const top = Math.max(...rated.map((s) => s.total));
  return { winners: rated.filter((s) => s.total === top), ratedCount, stories, ranked };
}
