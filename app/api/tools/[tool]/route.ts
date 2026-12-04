import { secretsMatch } from "../../../../lib/auth";
import { emitTrace } from "../../../../lib/prism";
import { isToolName, runHolderTool } from "../../../../lib/tools";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function traceSafe(output: unknown): unknown {
  if (!output || typeof output !== "object") return output;
  const copy = { ...(output as Record<string, unknown>) };
  if ("holder_token" in copy) copy.holder_token = "[redacted]";
  return copy;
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
  const sessionId = (typeof args.session_id === "string" && args.session_id.trim()
    ? args.session_id.trim()
    : `voice-${tool}`
  ).slice(0, 80);
  const result = await runHolderTool(tool, args, sessionId);

  const safeOutput = traceSafe(result.output);
  await emitTrace({
    model: `tool:${tool}`,
    inputMessages: [{ role: "tool", content: tool }],
    outputMessage: typeof safeOutput === "string" ? safeOutput : JSON.stringify(safeOutput),
    latencyMs: Date.now() - started,
    sessionId,
    toolCalls: result.steps,
    extra: { channel: "elevenlabs" },
  });

  return Response.json(result.output);
}
