import { readVoiceSessionToken } from "../../../../lib/auth";
import { readVoiceEvents } from "../../../../lib/voice-bus";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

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
      const stop = () => {
        if (timer) clearInterval(timer);
        try {
          controller.close();
        } catch {
          // The browser already hung up.
        }
      };
      request.signal.addEventListener("abort", stop);
    },
    cancel() {
      if (timer) clearInterval(timer);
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
