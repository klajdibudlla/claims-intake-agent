import { readVoiceSessionToken, secretsMatch } from "../../../../lib/auth";
import { emitTrace } from "../../../../lib/prism";
import { isToolName, runHolderTool } from "../../../../lib/tools";
import { liveVoiceSession, publishVoiceEvent, redactVoiceOutput, registerVoiceSession } from "../../../../lib/voice-bus";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function voiceToken(request: Request, args: Record<string, unknown>): string {
  const header = request.headers.get("x-fnol-voice-token")?.trim();
  if (header) return header;
  const query = new URL(request.url).searchParams.get("voice_session_token")?.trim();
  if (query) return query;
  const body = args.voice_session_token ?? args.voiceSessionToken;
  return typeof body === "string" ? body.trim() : "";
}

export async function POST(request: Request, context: { params: Promise<{ tool: string }> }) {
  const { tool } = await context.params;
  if (!isToolName(tool)) {
    return Response.json({ ok: false, code: "unknown_tool" }, { status: 404 });
  }

  const expected = process.env.ELEVENLABS_TOOL_SECRET;
  if (!expected) {
    return Response.json({ ok: false, code: "not_configured", message: "Tool endpoint is not configured." }, { status: 503 });
  }
  if (!secretsMatch(request.headers.get("x-elevenlabs-tool-secret"), expected)) {
    return Response.json({ ok: false, code: "unauthorized" }, { status: 401 });
  }

  let args: Record<string, unknown>;
  try {
    const body = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return Response.json({ ok: false, code: "bad_json" }, { status: 400 });
    }
    args = body as Record<string, unknown>;
  } catch {
    return Response.json({ ok: false, code: "bad_json" }, { status: 400 });
  }

  const started = Date.now();
  const hinted = (typeof args.session_id === "string" ? args.session_id.trim() : "").slice(0, 80);
  const voice = readVoiceSessionToken(voiceToken(request, args));
  const live = hinted ? liveVoiceSession(hinted) : null;
  const sessionId = (voice?.sessionId || hinted || `voice-${tool}`).slice(0, 80);
  const result = await runHolderTool(tool, args, sessionId);
  const samePolicy = !voice || !result.policyNumber || result.policyNumber === voice.policyNumber;
  if (voice && samePolicy) {
    registerVoiceSession(voice.sessionId, voice.policyNumber);
    publishVoiceEvent(voice.sessionId, tool, result.output);
  } else if (live && (!result.policyNumber || result.policyNumber === live.policyNumber)) {
    publishVoiceEvent(live.sessionId, tool, result.output);
  }

  const safeOutput = redactVoiceOutput(result.output);
  await emitTrace({
    model: `tool:${tool}`,
    inputMessages: [{ role: "tool", content: tool }],
    outputMessage: typeof safeOutput === "string" ? safeOutput : JSON.stringify(safeOutput),
    latencyMs: Date.now() - started,
    sessionId,
    toolCalls: result.steps,
    extra: { channel: "voice" },
  });

  return Response.json(result.output);
}
