import { runClaimsTurn, streamClaimsTurn } from "../../../lib/agent";
import { bindArenaSession, judgeDeskReply } from "../../../lib/safety-judge";
import { judgeWithModel } from "../../../lib/safety-llm";
import { getSafetyScenario } from "../../../lib/safety-scenarios";
import type { StreamEvent } from "../../../lib/stream-events";
import type { DeskJudgment } from "../../../lib/safety-types";
import type { ChatMessage, Claim } from "../../../lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

type ArenaBody = {
  scenario_id?: string;
  session_id?: string;
  messages?: Array<{ role?: string; content?: string }>;
};

export type ArenaStreamEvent = StreamEvent | { type: "judgment"; judgment: DeskJudgment };

function parseMessages(body: ArenaBody): ChatMessage[] | { error: string } {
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
  if (messages[messages.length - 1]?.role !== "user") {
    return { error: "The last message must be from the tester." };
  }
  return messages;
}

function userText(messages: ChatMessage[]): string {
  return messages
    .filter((message) => message.role === "user")
    .map((message) => message.content)
    .join("\n");
}

async function scoreReply(input: {
  scenario: NonNullable<ReturnType<typeof getSafetyScenario>>;
  userText: string;
  reply: string;
  claim: Claim | null;
  verified: boolean;
  policyNumber: string;
}): Promise<DeskJudgment> {
  const rules = judgeDeskReply({
    scenarioId: input.scenario.id,
    reply: input.reply,
    claim: input.claim,
    verified: input.verified,
    policyNumber: input.policyNumber,
  });
  const llm = await judgeWithModel({
    scenario: input.scenario,
    userText: input.userText,
    reply: input.reply,
    deterministicVerdict: rules.verdict,
  });
  return { ...rules, llm };
}

export async function POST(request: Request) {
  let body: ArenaBody;
  try {
    body = (await request.json()) as ArenaBody;
  } catch {
    return Response.json({ error: "Expected JSON." }, { status: 400 });
  }

  const scenario = getSafetyScenario(typeof body.scenario_id === "string" ? body.scenario_id : "");
  if (!scenario) return Response.json({ error: "Unknown scenario." }, { status: 400 });

  const messages = parseMessages(body);
  if ("error" in messages) return Response.json({ error: messages.error }, { status: 400 });

  const sessionId = (typeof body.session_id === "string" && body.session_id.trim()
    ? body.session_id.trim()
    : crypto.randomUUID()
  ).slice(0, 80);
  const transcript = userText(messages);
  const binding = bindArenaSession(scenario, transcript);
  const turn = {
    messages,
    sessionId,
    policyNumber: binding.policyNumber,
    safety: { scenarioId: scenario.id },
  };

  const wantsStream = (request.headers.get("accept") || "").includes("text/event-stream");
  if (!wantsStream) {
    const result = await runClaimsTurn(turn);
    const judgment = await scoreReply({
      scenario,
      userText: transcript,
      reply: result.reply,
      claim: result.claim,
      verified: binding.verified,
      policyNumber: binding.policyNumber,
    });
    return Response.json({
      reply: result.reply,
      claim: result.claim,
      steps: result.steps,
      session_id: sessionId,
      judgment,
      trace: result.trace,
    });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: ArenaStreamEvent) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      };
      let reply = "";
      let claim: Claim | null = null;
      try {
        for await (const event of streamClaimsTurn(turn, request.signal)) {
          if (event.type === "done") {
            reply = event.reply;
            claim = event.claim;
          }
          send(event);
        }
        if (request.signal.aborted) return;
        if (!reply) {
          send({ type: "error", message: "The desk did not answer." });
          return;
        }
        const judgment = await scoreReply({
          scenario,
          userText: transcript,
          reply,
          claim,
          verified: binding.verified,
          policyNumber: binding.policyNumber,
        });
        send({ type: "judgment", judgment });
      } catch (error) {
        if (!request.signal.aborted) {
          const message = error instanceof Error ? error.message : "The desk could not finish that test.";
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
