import type { ChatTurn, PublicClaim, StoredSession } from "./model";

const KEY = "fnol_desk_sessions";

function isTurn(value: unknown): value is ChatTurn {
  if (!value || typeof value !== "object") return false;
  const turn = value as Partial<ChatTurn>;
  return (turn.role === "user" || turn.role === "assistant") && typeof turn.content === "string";
}

function isClaim(value: unknown): value is PublicClaim {
  if (!value || typeof value !== "object") return false;
  const claim = value as Partial<PublicClaim>;
  return (
    typeof claim.id === "string" &&
    typeof claim.policyNumber === "string" &&
    typeof claim.lossDate === "string" &&
    typeof claim.address === "string" &&
    typeof claim.peril === "string" &&
    typeof claim.coverageResult === "string" &&
    typeof claim.route === "string" &&
    typeof claim.deductibleNote === "string" &&
    Array.isArray(claim.flags) &&
    Array.isArray(claim.documentsRequested) &&
    Array.isArray(claim.citedClauses)
  );
}

function isSession(value: unknown): value is StoredSession {
  if (!value || typeof value !== "object") return false;
  const row = value as Partial<StoredSession>;
  return (
    typeof row.id === "string" &&
    typeof row.policyNumber === "string" &&
    typeof row.title === "string" &&
    typeof row.updatedAt === "number" &&
    Array.isArray(row.turns) &&
    row.turns.every(isTurn) &&
    (row.claim === null || isClaim(row.claim))
  );
}

export function readSessions(): StoredSession[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isSession).slice(0, 20);
  } catch {
    return [];
  }
}

export function writeSessions(sessions: StoredSession[]) {
  window.localStorage.setItem(KEY, JSON.stringify(sessions.slice(0, 12)));
}

export function upsertSession(session: StoredSession): StoredSession[] {
  const rest = readSessions().filter((item) => item.id !== session.id);
  const keep = session.turns.length > 0 || session.claim;
  const next = (keep ? [session, ...rest] : rest).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 12);
  writeSessions(next);
  return next;
}
