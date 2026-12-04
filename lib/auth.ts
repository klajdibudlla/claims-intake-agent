import { createHmac, randomBytes, timingSafeEqual } from "crypto";

/**
 * Demo session auth for the hackathon.
 *
 * TODO(Clerk): replace this cookie with Clerk. The chat UI should require a
 * signed-in user whose metadata.policyNumber is the only policy lookup_policy
 * will read. Do not trust a policy number typed into the chat. Suggested env:
 * NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY, CLERK_SECRET_KEY.
 */

type SessionPayload = {
  kind: "session";
  policyNumber: string;
  exp: number;
};

type HolderPayload = {
  kind: "holder";
  policyNumber: string;
  exp: number;
};

type VoicePayload = {
  kind: "voice";
  sessionId: string;
  policyNumber: string;
  exp: number;
};

type AdjusterPayload = {
  kind: "adjuster";
  adjusterId: string;
  name: string;
  exp: number;
};

type SignedPayload = SessionPayload | HolderPayload | AdjusterPayload | VoicePayload;

const COOKIE = "fnol_session";
const TWELVE_HOURS_MS = 12 * 60 * 60 * 1000;
const VOICE_SESSION_MS = 30 * 60 * 1000;

function secret(): string {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  const g = globalThis as unknown as { __fnolSessionSecret?: string };
  if (!g.__fnolSessionSecret) g.__fnolSessionSecret = randomBytes(32).toString("hex");
  return g.__fnolSessionSecret;
}

function sign(payload: SignedPayload): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = createHmac("sha256", secret()).update(body).digest("base64url");
  return `${body}.${sig}`;
}

function unsign<T extends { kind: string; exp: number }>(token: string, kind: T["kind"]): T | null {
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expected = createHmac("sha256", secret()).update(body).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as T;
    if (payload.kind !== kind || typeof payload.exp !== "number" || payload.exp < Date.now()) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function sessionCookieName(): string {
  return COOKIE;
}

export function issueSessionToken(policyNumber: string): string {
  return sign({ kind: "session", policyNumber, exp: Date.now() + TWELVE_HOURS_MS });
}

export function readSessionToken(token: string | undefined | null): { policyNumber: string } | null {
  if (!token) return null;
  const payload = unsign<SessionPayload>(token, "session");
  if (!payload?.policyNumber) return null;
  return { policyNumber: payload.policyNumber };
}

export function issueHolderToken(policyNumber: string): string {
  return sign({ kind: "holder", policyNumber, exp: Date.now() + TWELVE_HOURS_MS });
}

export function readHolderToken(token: string | undefined | null): { policyNumber: string } | null {
  if (!token) return null;
  const payload = unsign<HolderPayload>(token, "holder");
  if (!payload?.policyNumber) return null;
  return { policyNumber: payload.policyNumber };
}

/** Binds one ElevenLabs call to the signed-in desk session. The browser passes it as a dynamic variable. */
export function issueVoiceSessionToken(sessionId: string, policyNumber: string): string {
  return sign({
    kind: "voice",
    sessionId: sessionId.slice(0, 80),
    policyNumber,
    exp: Date.now() + VOICE_SESSION_MS,
  });
}

export function readVoiceSessionToken(
  token: string | undefined | null,
): { sessionId: string; policyNumber: string } | null {
  if (!token) return null;
  const payload = unsign<VoicePayload>(token, "voice");
  if (!payload?.policyNumber || !payload.sessionId) return null;
  return { sessionId: payload.sessionId, policyNumber: payload.policyNumber };
}

export function secretsMatch(given: string | null | undefined, expected: string | undefined): boolean {
  if (!given || !expected) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: TWELVE_HOURS_MS / 1000,
  };
}

/**
 * Demo-only adjuster sign-in for the hackathon desk.
 * The fallback passcode is not a secret. Set ADJUSTER_PASSCODE to replace it.
 * This cookie is separate from the policyholder session.
 */
export const DEMO_ADJUSTER = { id: "adj-demo", name: "Avery Quinn" } as const;

/** Documented demo default. Used only when ADJUSTER_PASSCODE is empty. */
export const DEMO_ADJUSTER_PASSCODE = "covey-demo";

const ADJUSTER_COOKIE = "fnol_adjuster";

export function adjusterPasscode(): string {
  const fromEnv = process.env.ADJUSTER_PASSCODE?.trim();
  return fromEnv || DEMO_ADJUSTER_PASSCODE;
}

export function adjusterCookieName(): string {
  return ADJUSTER_COOKIE;
}

export function issueAdjusterToken(): string {
  const payload: AdjusterPayload = {
    kind: "adjuster",
    adjusterId: DEMO_ADJUSTER.id,
    name: DEMO_ADJUSTER.name,
    exp: Date.now() + TWELVE_HOURS_MS,
  };
  return sign(payload);
}

export function readAdjusterToken(token: string | undefined | null): { id: string; name: string } | null {
  if (!token) return null;
  const payload = unsign<AdjusterPayload>(token, "adjuster");
  if (!payload || payload.adjusterId !== DEMO_ADJUSTER.id || payload.name !== DEMO_ADJUSTER.name) return null;
  return { id: payload.adjusterId, name: payload.name };
}
