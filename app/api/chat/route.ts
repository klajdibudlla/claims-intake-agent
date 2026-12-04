import { cookies } from "next/headers";
import { runClaimsTurn, streamClaimsTurn } from "../../../lib/agent";
import type { StreamEvent } from "../../../lib/stream-events";
import { readSessionToken } from "../../../lib/auth";
import { authenticateHolder, getPolicy } from "../../../lib/policies";
import type { Attachment, ChatMessage } from "../../../lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

type DemoAuth = {
  policy_number?: string;
  policyNumber?: string;
  last_name?: string;
  lastName?: string;
};

type ChatBody = {
  messages?: Array<{ role?: string; content?: string }>;
  session_id?: string;
  demo_auth?: DemoAuth;
  attachments?: Array<{ name?: string; mime?: string; size?: number }>;
};

function resolvePolicy(body: ChatBody, cookieToken: string | undefined): { policyNumber: string } | { error: string; status: number } {
  const demo = body.demo_auth;
  if (demo && process.env.ALLOW_DEMO_AUTH !== "false") {
    const auth = authenticateHolder(
      demo.policy_number || demo.policyNumber || "",
      demo.last_name || demo.lastName || "",
    );
    if (!auth.ok) {
      return { error: "That policy number and last name do not match.", status: 401 };
    }
    return { policyNumber: auth.policy.policyNumber };
  }
  const session = readSessionToken(cookieToken);
  if (!session || !getPolicy(session.policyNumber)) {
    return { error: "Sign in with your policy number and last name.", status: 401 };
  }
  return { policyNumber: session.policyNumber };
}

function parseMessages(body: ChatBody): ChatMessage[] | { error: string } {
  if (!Array.isArray(body.messages) || body.messages.length === 0 || body.messages.length > 40) {
    return { error: "messages must be an array of 1 to 40 turns." };
  }
  const messages: ChatMessage[] = [];
  for (const message of body.messages) {
    if (!message || (message.role !== "user" && message.role !== "assistant")) {
      return { error: "Each message needs role user or assistant." };
    }
    if (typeof message.content !== "string" || message.content.length > 8000) {
      return { error: "Each message needs text under 8000 characters." };
    }
    messages.push({ role: message.role, content: message.content });
  }
  return messages;
}

function parseAttachments(body: ChatBody): Attachment[] | { error: string } {
  if (!body.attachments) return [];
  if (!Array.isArray(body.attachments) || body.attachments.length > 5) {
    return { error: "Attach at most 5 files." };
  }
  const attachments: Attachment[] = [];
  for (const file of body.attachments) {
    if (!file || typeof file.name !== "string" || file.name.length === 0 || file.name.length > 200) {
      return { error: "Each attachment needs a file name." };
    }
    const size = typeof file.size === "number" && file.size >= 0 ? file.size : 0;
    attachments.push({
      name: file.name,
      mime: typeof file.mime === "string" ? file.mime.slice(0, 100) : "application/octet-stream",
      size,
    });
  }
  return attachments;
}

export async function POST(request: Request) {
  let body: ChatBody;
  try {
    body = (await request.json()) as ChatBody;
  } catch {
    return Response.json({ error: "Expected JSON." }, { status: 400 });
  }

  const jar = await cookies();
  const policy = resolvePolicy(body, jar.get("fnol_session")?.value);
  if ("error" in policy) return Response.json({ error: policy.error }, { status: policy.status });

  const messages = parseMessages(body);
  if ("error" in messages) return Response.json({ error: messages.error }, { status: 400 });
  const attachments = parseAttachments(body);
  if ("error" in attachments) return Response.json({ error: attachments.error }, { status: 400 });

  const sessionId = (typeof body.session_id === "string" && body.session_id.trim()
    ? body.session_id.trim()
    : crypto.randomUUID()
  ).slice(0, 80);

  const turn = {
    messages,
    sessionId,
    policyNumber: policy.policyNumber,
    attachments,
  };
  const wantsStream = (request.headers.get("accept") || "").includes("text/event-stream");
  if (!wantsStream) {
    const result = await runClaimsTurn(turn);
    return Response.json({
      reply: result.reply,
      claim: result.claim,
      steps: result.steps,
      session_id: sessionId,
      trace: result.trace,
    });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: StreamEvent) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      };
      try {
        for await (const event of streamClaimsTurn(turn, request.signal)) {
          send(event);
        }
      } catch (error) {
        if (!request.signal.aborted) {
          const message = error instanceof Error ? error.message : "The desk could not finish that reply.";
          try {
            send({ type: "error", message });
          } catch {
            // The client has gone.
          }
        }
      } finally {
        try {
          controller.close();
        } catch {
          // Already closed.
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
