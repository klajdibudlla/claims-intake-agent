import { cookies } from "next/headers";
import { issueVoiceSessionToken, readSessionToken, sessionCookieName } from "../../../../lib/auth";
import { getPolicy } from "../../../../lib/policies";
import { registerVoiceSession } from "../../../../lib/voice-bus";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const jar = await cookies();
  const session = readSessionToken(jar.get(sessionCookieName())?.value);
  const policy = session ? getPolicy(session.policyNumber) : undefined;
  if (!policy) {
    return Response.json({ ok: false, error: "Sign in with your policy number and last name." }, { status: 401 });
  }

  let body: { session_id?: unknown };
  try {
    body = (await request.json()) as { session_id?: unknown };
  } catch {
    return Response.json({ ok: false, error: "Expected JSON." }, { status: 400 });
  }
  const sessionId = typeof body.session_id === "string" ? body.session_id.trim().slice(0, 80) : "";
  if (!sessionId) {
    return Response.json({ ok: false, error: "session_id is required." }, { status: 400 });
  }

  registerVoiceSession(sessionId, policy.policyNumber);
  return Response.json({
    ok: true,
    session_id: sessionId,
    token: issueVoiceSessionToken(sessionId, policy.policyNumber),
  });
}
