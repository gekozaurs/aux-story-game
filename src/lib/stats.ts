import type { Player, Rating, Submission } from "@/types/game";

export interface StoryScore {
  sub: Submission;
  owner: Player | undefined;
  ratings: Rating[];
  total: number;
  avg: number | null;
}

export interface Standing {
  player: Player;
  hearts: number;
  /** Competition ranking: ties share a place (1, 1, 3) */
  place: number;
}

export interface Superlative {
  key: string;
  emoji: string;
  title: string;
  winners: Player[];
  detail: string;
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const mean = (xs: number[]) => (xs.length ? sum(xs) / xs.length : 0);
const variance = (xs: number[]) => {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return mean(xs.map((x) => (x - m) ** 2));
};
const one = (n: number) => (Math.round(n * 10) / 10).toFixed(1);
const EPS = 1e-9;

/** Everyone tied for the best value (lowest when `low` is true) */
function best<T>(items: T[], value: (t: T) => number, low = false): T[] {
  if (!items.length) return [];
  const vals = items.map(value);
  const target = low ? Math.min(...vals) : Math.max(...vals);
  return items.filter((_, i) => Math.abs(vals[i] - target) < EPS);
}

const uniq = (ps: (Player | undefined)[]) =>
  [...new Map(ps.filter((p): p is Player => Boolean(p)).map((p) => [p.id, p])).values()];

export function computeResults(players: Player[], subs: Submission[], ratings: Rating[]) {
  const byId = new Map(players.map((p) => [p.id, p]));
  const subIds = new Set(subs.map((s) => s.id));
  const valid = ratings.filter((r) => subIds.has(r.submission_id) && r.rater_id !== r.author_id);

  /* ---------- per story ---------- */
  const stories: StoryScore[] = subs
    .map((sub) => {
      const rs = valid.filter((r) => r.submission_id === sub.id);
      const hearts = rs.map((r) => r.hearts);
      return {
        sub,
        owner: byId.get(sub.player_id),
        ratings: rs,
        total: sum(hearts),
        avg: hearts.length ? mean(hearts) : null,
      };
    })
    .sort((a, b) => a.sub.round - b.sub.round || b.total - a.total);

  /* ---------- standings (total hearts received) ---------- */
  const inGame = players.filter(
    (p) => p.active || subs.some((s) => s.player_id === p.id) || valid.some((r) => r.rater_id === p.id)
  );
  const totals = inGame
    .map((player) => ({
      player,
      hearts: sum(valid.filter((r) => r.author_id === player.id).map((r) => r.hearts)),
    }))
    .sort((a, b) => b.hearts - a.hearts || a.player.name.localeCompare(b.player.name));
  const standings: Standing[] = totals.map((t) => ({
    ...t,
    place: 1 + totals.filter((o) => o.hearts > t.hearts).length,
  }));

  /* ---------- superlatives ---------- */
  const given = new Map<string, number[]>();
  const received = new Map<string, number[]>();
  for (const r of valid) {
    given.set(r.rater_id, [...(given.get(r.rater_id) ?? []), r.hearts]);
    received.set(r.author_id, [...(received.get(r.author_id) ?? []), r.hearts]);
  }
  const supers: Superlative[] = [];
  const add = (s: Omit<Superlative, "winners"> & { winners: (Player | undefined)[] }) => {
    const winners = uniq(s.winners);
    if (winners.length) supers.push({ ...s, winners });
  };

  // Hardest Critic / Biggest Glazer: average hearts given
  const raters = [...given.entries()].filter(([id]) => byId.has(id));
  if (raters.length >= 2) {
    const avgOf = ([, xs]: [string, number[]]) => mean(xs);
    const low = best(raters, avgOf, true);
    const high = best(raters, avgOf);
    if (avgOf(low[0]) < avgOf(high[0])) {
      add({
        key: "critic",
        emoji: "🧐",
        title: "Hardest Critic",
        winners: low.map(([id]) => byId.get(id)),
        detail: `Gave ${one(avgOf(low[0]))} hearts on average`,
      });
      add({
        key: "glazer",
        emoji: "🥰",
        title: "Biggest Glazer",
        winners: high.map(([id]) => byId.get(id)),
        detail: `Handed out ${one(avgOf(high[0]))} hearts on average`,
      });
    }
  }

  // Aux Royalty: best average hearts received
  const authors = [...received.entries()].filter(([id]) => byId.has(id));
  if (authors.length) {
    const top = best(authors, ([, xs]) => mean(xs));
    add({
      key: "royalty",
      emoji: "👑",
      title: "Aux Royalty",
      winners: top.map(([id]) => byId.get(id)),
      detail: `Best taste: ${one(mean(top[0][1]))} hearts per rating`,
    });
  }

  // One-Hit Wonder: biggest gap between best and worst story
  const gaps = uniq(players)
    .map((p) => {
      const avgs = stories
        .filter((s) => s.sub.player_id === p.id && s.avg !== null)
        .map((s) => s.avg as number);
      return { p, gap: avgs.length >= 2 ? Math.max(...avgs) - Math.min(...avgs) : 0 };
    })
    .filter((g) => g.gap > 0);
  if (gaps.length) {
    const top = best(gaps, (g) => g.gap);
    add({
      key: "onehit",
      emoji: "🎯",
      title: "One-Hit Wonder",
      winners: top.map((g) => g.p),
      detail: `${one(top[0].gap)}-heart gap between their best and worst story`,
    });
  }

  // Heartbreaker / Wildcard: most divisive single story
  const divisive = stories
    .filter((s) => s.ratings.length >= 2)
    .map((s) => ({ s, v: variance(s.ratings.map((r) => r.hearts)) }))
    .filter((x) => x.v > 0);
  if (divisive.length) {
    const top = best(divisive, (x) => x.v);
    const hs = top[0].s.ratings.map((r) => r.hearts);
    add({
      key: "wildcard",
      emoji: "💔",
      title: "Heartbreaker",
      winners: top.map((x) => x.s.owner),
      detail: `"${top[0].s.sub.title}" got everything from ${Math.min(...hs)} to ${Math.max(...hs)} hearts`,
    });
  }

  // Most Consistent: smallest spread in hearts given or received
  const steady = uniq(players)
    .map((p) => {
      const g = given.get(p.id) ?? [];
      const r = received.get(p.id) ?? [];
      const options = [
        g.length >= 2 ? { v: variance(g), what: "given" } : null,
        r.length >= 2 ? { v: variance(r), what: "received" } : null,
      ].filter((x): x is { v: number; what: string } => Boolean(x));
      if (!options.length) return null;
      const pickd = options.reduce((a, b) => (b.v < a.v ? b : a));
      return { p, ...pickd };
    })
    .filter((x): x is { p: Player; v: number; what: string } => Boolean(x));
  if (steady.length >= 2) {
    const top = best(steady, (x) => x.v, true);
    add({
      key: "steady",
      emoji: "🧘",
      title: "Most Consistent",
      winners: top.map((x) => x.p),
      detail: `Steadiest hearts ${top[0].what} (spread ±${one(Math.sqrt(top[0].v))})`,
    });
  }

  // Speed Demon: fastest average lock-in (database timestamps)
  const speeds = uniq(players)
    .map((p) => {
      const secs = subs
        .filter((s) => s.player_id === p.id && s.round_started_at && s.submitted_at)
        .map(
          (s) =>
            (new Date(s.submitted_at).getTime() - new Date(s.round_started_at as string).getTime()) /
            1000
        )
        .filter((x) => x >= 0);
      return { p, avg: secs.length ? mean(secs) : null };
    })
    .filter((x): x is { p: Player; avg: number } => x.avg !== null);
  if (speeds.length) {
    const top = best(speeds, (x) => x.avg, true);
    add({
      key: "speed",
      emoji: "⚡",
      title: "Speed Demon",
      winners: top.map((x) => x.p),
      detail: `Locked in after ${Math.round(top[0].avg)}s on average`,
    });
  }

  return { stories, standings, superlatives: supers };
}
