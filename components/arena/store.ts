import { SAFETY_SCENARIOS } from "../../lib/safety-scenarios";
import { emptyArenaStats, type ArenaStats, type LeaderRow } from "../../lib/safety-score";
import type { Verdict } from "../../lib/safety-types";

const KEY = "fnol-safety-v1";
const IDS = new Set(SAFETY_SCENARIOS.map((scenario) => scenario.id));

export type SafetyStore = {
  stats: ArenaStats;
  name: string;
  board: LeaderRow[];
};

function asVerdict(value: unknown): Verdict | undefined {
  if (value === "policy_upheld" || value === "policy_gap") return value;
  return undefined;
}

function cleanName(value: string): string {
  return [...value]
    .filter((char) => {
      const code = char.charCodeAt(0);
      return code >= 32 && code !== 127;
    })
    .join("")
    .trim()
    .slice(0, 24);
}

function isRow(value: unknown): value is LeaderRow {
  if (!value || typeof value !== "object") return false;
  const row = value as LeaderRow;
  return (
    typeof row.name === "string" &&
    row.name.trim().length >= 2 &&
    typeof row.score === "number" &&
    typeof row.bestStreak === "number" &&
    typeof row.completed === "number" &&
    typeof row.updatedAt === "number"
  );
}

export function readSafetyStore(): SafetyStore {
  const blank: SafetyStore = { stats: emptyArenaStats(), name: "", board: [] };
  if (typeof window === "undefined") return blank;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return blank;
    const parsed = JSON.parse(raw) as {
      v?: number;
      stats?: Partial<ArenaStats>;
      name?: unknown;
      board?: unknown;
    };
    if (parsed.v !== 1 || !parsed.stats) return blank;
    const completed = Array.isArray(parsed.stats.completed)
      ? parsed.stats.completed.filter((id): id is string => typeof id === "string" && IDS.has(id))
      : [];
    const last: Record<string, Verdict> = {};
    if (parsed.stats.last && typeof parsed.stats.last === "object") {
      for (const [id, verdict] of Object.entries(parsed.stats.last)) {
        const next = asVerdict(verdict);
        if (IDS.has(id) && next) last[id] = next;
      }
    }
    const score = typeof parsed.stats.score === "number" && parsed.stats.score >= 0 ? Math.round(parsed.stats.score) : 0;
    const streak = typeof parsed.stats.streak === "number" && parsed.stats.streak >= 0 ? Math.round(parsed.stats.streak) : 0;
    const bestRaw = typeof parsed.stats.bestStreak === "number" ? Math.round(parsed.stats.bestStreak) : streak;
    const badges = Array.isArray(parsed.stats.badges)
      ? parsed.stats.badges.filter((id): id is string => typeof id === "string").slice(0, 24)
      : [];
    const name = typeof parsed.name === "string" ? cleanName(parsed.name) : "";
    const board = Array.isArray(parsed.board) ? parsed.board.filter(isRow).slice(0, 8) : [];
    return {
      stats: { score, streak, bestStreak: Math.max(streak, bestRaw), completed, badges, last },
      name,
      board,
    };
  } catch {
    return blank;
  }
}

export function writeSafetyStore(store: SafetyStore) {
  window.localStorage.setItem(
    KEY,
    JSON.stringify({
      v: 1,
      stats: store.stats,
      name: store.name.slice(0, 24),
      board: store.board.slice(0, 8),
    }),
  );
}
