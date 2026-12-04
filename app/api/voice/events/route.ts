import { readVoiceSessionToken } from "../../../../lib/auth";
import { readVoiceEvents } from "../../../../lib/voice-bus";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Close before the platform kills the function so the desk can reconnect. */
const STREAM_LIMIT_MS = 270_000;

function tokenFrom(request: Request): string {
  const url = new URL(request.url);
  return url.searchParams.get("token")?.trim() || request.headers.get("x-fnol-voice-token")?.trim() || "";
}

function afterFrom(request: Request): number {
  const raw = new URL(request.url).searchParams.get("after");
  const after = raw ? Number(raw) : 0;
  return Number.isFinite(after) && after > 0 ? Math.floor(after) : 0;
}

export async function GET(request: Request) {
  const voice = readVoiceSessionToken(tokenFrom(request));
  if (!voice) return Response.json({ ok: false, error: "Voice session expired." }, { status: 401 });

  const url = new URL(request.url);
  const stream = url.searchParams.get("stream") === "1";
  if (!stream) {
    const events = readVoiceEvents(voice.sessionId, afterFrom(request));
    return Response.json({ ok: true, session_id: voice.sessionId, events });
  }

  const encoder = new TextEncoder();
  let cursor = afterFrom(request);
  let timer: ReturnType<typeof setInterval> | null = null;
  let limit: ReturnType<typeof setTimeout> | null = null;
  const stop = (controller: ReadableStreamDefaultController<Uint8Array>) => {
    if (timer) clearInterval(timer);
    if (limit) clearTimeout(limit);
    timer = null;
    limit = null;
    try {
      controller.close();
    } catch {
      // The browser already hung up.
    }
  };
  const body = new ReadableStream({
    start(controller) {
      const send = () => {
        const events = readVoiceEvents(voice.sessionId, cursor);
        for (const event of events) {
          cursor = event.seq;
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        }
        controller.enqueue(encoder.encode(`: ping\n\n`));
      };
      send();
      timer = setInterval(send, 400);
      limit = setTimeout(() => stop(controller), STREAM_LIMIT_MS);
      request.signal.addEventListener("abort", () => stop(controller));
    },
    cancel() {
      if (timer) clearInterval(timer);
      if (limit) clearTimeout(limit);
      timer = null;
      limit = null;
    },
  });

  return new Response(body, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
