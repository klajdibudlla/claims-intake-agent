import { mkdirSync, readFileSync, writeFileSync } from "fs";

/**
 * Same-process log of voice tool results.
 *
 * The browser's primary path is the ElevenLabs client event that echoes the
 * webhook body. This log is the backup when that event is not enabled: the
 * tool route publishes here, and the desk polls it. On Vercel the webhook and
 * the poll can land on different instances, so this backup is best-effort.
 * A warm Node process (local dev, or one instance that happens to see both)
 * delivers every event.
 */

export type VoiceBusEvent = {
  seq: number;
  id: string;
  sessionId: string;
  tool: string;
  output: unknown;
  at: number;
};

type Bucket = {
  policyNumber: string;
  liveUntil: number;
  seq: number;
  events: VoiceBusEvent[];
};

type Bus = { sessions: Map<string, Bucket> };

const FILE = "/tmp/fnol-voice-events.json";
const LIVE_MS = 30 * 60 * 1000;
const MAX_EVENTS = 40;

function empty(): Bus {
  return { sessions: new Map() };
}

function bus(): Bus {
  const g = globalThis as unknown as { __fnolVoiceBus?: Bus };
  if (!g.__fnolVoiceBus) {
    g.__fnolVoiceBus = empty();
    hydrate(g.__fnolVoiceBus);
  }
  return g.__fnolVoiceBus;
}

function hydrate(target: Bus) {
  try {
    const parsed = JSON.parse(readFileSync(FILE, "utf8")) as { sessions?: Array<[string, Bucket]> };
    if (!Array.isArray(parsed.sessions)) return;
    for (const entry of parsed.sessions) {
      if (!Array.isArray(entry) || entry.length !== 2) continue;
      const [id, bucket] = entry;
      if (!id || !bucket || !Array.isArray(bucket.events)) continue;
      target.sessions.set(id, bucket);
    }
  } catch {
    // First process on this instance.
  }
}

function persist(target: Bus) {
  try {
    mkdirSync("/tmp", { recursive: true });
    const sessions = [...target.sessions.entries()].slice(-80);
    writeFileSync(FILE, JSON.stringify({ sessions }));
  } catch {
    // The in-memory copy still serves this process.
  }
}

function prune(target: Bus, now: number) {
  for (const [id, bucket] of target.sessions) {
    if (bucket.liveUntil < now && bucket.events.every((event) => now - event.at > LIVE_MS)) {
      target.sessions.delete(id);
    }
  }
}

export function redactVoiceOutput(output: unknown): unknown {
  if (!output || typeof output !== "object") return output;
  if (Array.isArray(output)) return output.map((item) => redactVoiceOutput(item));
  const copy: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(output as Record<string, unknown>)) {
    if (key === "holder_token" || key === "holderToken") {
      copy[key] = "[redacted]";
      continue;
    }
    copy[key] = value && typeof value === "object" ? redactVoiceOutput(value) : value;
  }
  return copy;
}

export function registerVoiceSession(sessionId: string, policyNumber: string) {
  const id = sessionId.slice(0, 80);
  if (!id) return;
  const target = bus();
  const existing = target.sessions.get(id);
  target.sessions.set(id, {
    policyNumber,
    liveUntil: Date.now() + LIVE_MS,
    seq: existing?.seq ?? 0,
    events: existing?.events ?? [],
  });
  persist(target);
}

export function liveVoiceSession(sessionId: string): { sessionId: string; policyNumber: string } | null {
  const bucket = bus().sessions.get(sessionId);
  if (!bucket || bucket.liveUntil < Date.now()) return null;
  return { sessionId, policyNumber: bucket.policyNumber };
}

export function publishVoiceEvent(sessionId: string, tool: string, output: unknown): VoiceBusEvent | null {
  const id = sessionId.slice(0, 80);
  const target = bus();
  const bucket = target.sessions.get(id);
  if (!bucket || bucket.liveUntil < Date.now()) return null;
  bucket.seq += 1;
  const event: VoiceBusEvent = {
    seq: bucket.seq,
    id: `${id}:${bucket.seq}`,
    sessionId: id,
    tool,
    output: redactVoiceOutput(output),
    at: Date.now(),
  };
  bucket.events.push(event);
  if (bucket.events.length > MAX_EVENTS) bucket.events.splice(0, bucket.events.length - MAX_EVENTS);
  prune(target, Date.now());
  persist(target);
  return event;
}

export function readVoiceEvents(sessionId: string, afterSeq: number): VoiceBusEvent[] {
  const bucket = bus().sessions.get(sessionId);
  if (!bucket) return [];
  return bucket.events.filter((event) => event.seq > afterSeq);
}
