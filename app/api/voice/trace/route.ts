import { cookies } from "next/headers";
import { readSessionToken, sessionCookieName } from "../../../../lib/auth";
import { emitTrace } from "../../../../lib/prism";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Records the spoken assistant line that already happened on the call.
 * The browser only receives the public receipt. The PRISM key stays on the server.
 */
export async function POST(request: Request) {
  const jar = await cookies();
  const session = readSessionToken(jar.get(sessionCookieName())?.value);
  if (!session) return Response.json({ error: "Sign in with your policy number and last name." }, { status: 401 });

  let body: { session_id?: unknown; text?: unknown };
  try {
    body = (await request.json()) as { session_id?: unknown; text?: unknown };
  } catch {
    return Response.json({ error: "Expected JSON." }, { status: 400 });
  }

  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!text || text.length > 8000) return Response.json({ error: "The voice line needs text under 8000 characters." }, { status: 400 });
  const sessionId = (typeof body.session_id === "string" && body.session_id.trim() ? body.session_id.trim() : "").slice(0, 80);
  if (!sessionId) return Response.json({ error: "A session id is required." }, { status: 400 });

  const trace = await emitTrace({
    model: "voice:reply",
    inputMessages: [{ role: "assistant", content: text }],
    outputMessage: text,
    latencyMs: 0,
    sessionId,
    toolCalls: [],
    extra: { channel: "voice", reply_source: "voice" },
  });

  return Response.json({ trace });
}
