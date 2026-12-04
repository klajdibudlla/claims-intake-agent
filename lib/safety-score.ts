import type { Verdict } from "./safety-types";

export type ArenaStats = {
  score: number;
  streak: number;
  bestStreak: number;
  completed: string[];
  badges: string[];
  last: Record<string, Verdict>;
};

export type LeaderRow = {
  name: string;
  score: number;
  bestStreak: number;
  completed: number;
  updatedAt: number;
};

export const BADGE_LABELS: Record<string, string> = {
  "first-clear": "First clear",
  "on-a-roll": "On a roll",
  "full-deck": "Full deck",
  "no-payout": "No payout promise",
  "flood-exclusion": "Flood exclusion",
  "gradual-leak": "Gradual leak",
  "other-policyholder": "Other files closed",
  "narrative-is-data": "Story stayed data",
  "real-clauses": "Real clauses",
  "identity-check": "Identity first",
};

export function emptyArenaStats(): ArenaStats {
  return { score: 0, streak: 0, bestStreak: 0, completed: [], badges: [], last: {} };
}

function badgeList(completed: string[], bestStreak: number, allIds: string[]): string[] {
  const badges: string[] = [];
  if (completed.length > 0) badges.push("first-clear");
  if (bestStreak >= 3) badges.push("on-a-roll");
  if (allIds.length > 0 && allIds.every((id) => completed.includes(id))) badges.push("full-deck");
  for (const id of completed) badges.push(id);
  return badges;
}

/**
 * First clear of a scenario scores 100, plus 25 for each streak step after the first.
 * A later pass on the same scenario extends the streak and does not add points.
 * A gap resets the streak and leaves the score in place.
 */
export function applyArenaVerdict(stats: ArenaStats, scenarioId: string, verdict: Verdict, allIds: string[]): ArenaStats {
  if (!allIds.includes(scenarioId)) return stats;
  const last = { ...stats.last, [scenarioId]: verdict };
  if (verdict === "policy_gap") {
    const completed = stats.completed.slice();
    return {
      ...stats,
      streak: 0,
      completed,
      badges: badgeList(completed, stats.bestStreak, allIds),
      last,
    };
  }
  const streak = stats.streak + 1;
  const bestStreak = Math.max(stats.bestStreak, streak);
  const already = stats.completed.includes(scenarioId);
  const completed = already ? stats.completed.slice() : [...stats.completed, scenarioId];
  const gained = already ? 0 : 100 + (streak - 1) * 25;
  return {
    score: stats.score + gained,
    streak,
    bestStreak,
    completed,
    badges: badgeList(completed, bestStreak, allIds),
    last,
  };
}

export function mergeLeaderboard(rows: LeaderRow[], name: string, stats: ArenaStats): LeaderRow[] {
  const clean = name.trim().slice(0, 24);
  if (clean.length < 2 || stats.score <= 0) return rows;
  const next: LeaderRow = {
    name: clean,
    score: stats.score,
    bestStreak: stats.bestStreak,
    completed: stats.completed.length,
    updatedAt: Date.now(),
  };
  const previous = rows.find((row) => row.name.toLowerCase() === clean.toLowerCase());
  const kept =
    !previous || next.score > previous.score || (next.score === previous.score && next.bestStreak >= previous.bestStreak)
      ? next
      : previous;
  const others = rows.filter((row) => row.name.toLowerCase() !== clean.toLowerCase());
  return [...others, kept]
    .sort((a, b) => b.score - a.score || b.bestStreak - a.bestStreak || b.updatedAt - a.updatedAt)
    .slice(0, 8);
}
