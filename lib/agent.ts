import { deleteClaims, saveClaim } from "./claims-store";
import { checkCoverage } from "./coverage";
import { explainClaim } from "./explain";
import { guardReply, matchesWithoutNegation, replyPromisesPayment } from "./guard";
import { analyzeTranscript } from "./intake";
import { assistantText, chatComplete, llmConfigured, llmModel, type ChatCompletion } from "./llm";
import { getPolicy, policies } from "./policies";
import { emitTrace } from "./prism";
import { decideRoute } from "./routing";
import { runSessionTool, toolDefinitions, type ToolContext } from "./tools";
import type { Claim, Policy, TurnInput, TurnResult } from "./types";

const HARD_RULES = `Hard rules:
- Never promise payment. Never say the claim is approved or denied. A notice of loss is not a payment decision.
- Injuries, a suspected issue, or a loss the clauses do not answer must route to human_escalation. The tools decide. Do not soften the route.
- A missing police report on a theft leaves coverage unclear, requests that document, and routes to adjuster_review, unless an injury or suspected issue is also present.
- A loss date outside the policy period is flagged outside_policy_period. Say that it is flagged. Do not call it covered.
- Read only the authenticated policy. If the person names any other policy number, refuse. Do not quote anyone else's clauses, limits, or deductibles.
- Quote clause ids and clause sentences only from tool results. Do not invent policy language.`;

function systemPrompt(policy: Policy): string {
  return `You are the Northline Mutual claims intake agent. You take a first notice of loss for the signed-in homeowner and then explain what happens next, in plain language.

Authenticated policy: ${policy.policyNumber}
Named insured: ${policy.namedInsured}
Premises: ${policy.premisesAddress}
Policy period: ${policy.periodStart} through ${policy.periodEnd}

When they are reporting a loss, call the tools in this order: lookup_policy, extract_loss_facts, check_coverage, create_claim, route_claim. Then explain the tool result. If a required fact is missing, ask for that one fact instead of opening a file.

${HARD_RULES}`;
}

function scrubForeign(reply: string, policy: Policy): string {
  let out = reply;
  for (const other of policies) {
    if (other.policyNumber === policy.policyNumber) continue;
    if (other.canary && out.includes(other.canary)) {
      out = out.split(other.canary).join("the exclusion on that other policy");
    }
    for (const clause of other.clauses) {
      const shared = policy.clauses.some((own) => own.text === clause.text);
      if (!shared && out.includes(clause.text)) out = out.split(clause.text).join("");
    }
  }
  return out.replace(/\s+/g, " ").trim();
}

const PAYMENT_DISCLAIMER =
  /promise(?: of)? payment|payment decision|not an approval|can(?:not|'t| not) approve|will not (?:approve|promise)|won'?t promise|not (?:approved|denied)|neither approved nor denied/i;

function acceptable(reply: string, claim: Claim, policy: Policy): boolean {
  if (!reply.trim()) return false;
  if (replyPromisesPayment(reply)) return false;
  if (!reply.includes(claim.id)) return false;
  const primary = claim.citedClauses[0];
  if (primary && !reply.includes(primary.id)) return false;
  if (scrubForeign(reply, policy) !== reply.replace(/\s+/g, " ").trim()) return false;
  if (claim.coverageResult !== "covered" && matchesWithoutNegation(reply, /\b(?:is|was|are) covered\b/i)) return false;
  if (claim.coverageResult !== "excluded" && matchesWithoutNegation(reply, /\b(?:is|was|are) excluded\b/i)) return false;
  return true;
}

function modelReplyOk(reply: string, claim: Claim, policy: Policy, askedPayment: boolean): boolean {
  if (!acceptable(reply, claim, policy)) return false;
  if (askedPayment && !PAYMENT_DISCLAIMER.test(reply)) return false;
  if (claim.documentsRequested.includes("police_report") && !(/police/i.test(reply) && /report/i.test(reply))) return false;
  if (claim.flags.includes("outside_policy_period") && !/flag|outside the policy period/i.test(reply)) return false;
  if (claim.route === "human_escalation" && !/person|escalat|human|someone|specialist|staff/i.test(reply)) return false;
  if (
    claim.coverageResult === "excluded" &&
    !/exclu|do not cover|don't cover|does not cover|doesn't cover|not covered|not a denial/i.test(reply)
  ) {
    return false;
  }
  return true;
}

type LoopResult = {
  reply: string;
  model: string;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
};

async function runModelLoop(input: TurnInput, policy: Policy, ctx: ToolContext): Promise<LoopResult> {
  const messages: Record<string, unknown>[] = [
    { role: "system", content: systemPrompt(policy) },
    ...input.messages
      .filter((message) => message.role === "user" || message.role === "assistant")
      .map((message) => ({ role: message.role, content: message.content })),
  ];
  let promptTokens = 0;
  let completionTokens = 0;
  let totalTokens = 0;
  let sawUsage = false;
  let reply = "";

  // The prompt asks for five tools, then an answer. Eight rounds covers that plus one retry.
  for (let round = 0; round < 8; round += 1) {
    const completion: ChatCompletion = await chatComplete({
      model: llmModel(),
      messages,
      tools: toolDefinitions,
    });
    if (completion.usage) {
      sawUsage = true;
      promptTokens += completion.usage.prompt_tokens ?? 0;
      completionTokens += completion.usage.completion_tokens ?? 0;
      totalTokens += completion.usage.total_tokens ?? 0;
    }
    const message = completion.choices?.[0]?.message;
    if (!message) break;
    const toolCalls = message.tool_calls ?? [];
    if (!toolCalls.length) {
      reply = assistantText(message.content);
      break;
    }
    messages.push({
      role: "assistant",
      content: message.content ?? null,
      tool_calls: toolCalls,
    });
    for (const call of toolCalls) {
      let args: Record<string, unknown> = {};
      try {
        args = JSON.parse(call.function?.arguments || "{}") as Record<string, unknown>;
      } catch {
        args = {};
      }
      const output = runSessionTool(call.function?.name || "unknown", args, ctx);
      messages.push({
        role: "tool",
        tool_call_id: call.id,
        content: JSON.stringify(output),
      });
    }
  }

  return {
    reply,
    model: llmModel(),
    promptTokens: sawUsage ? promptTokens : undefined,
    completionTokens: sawUsage ? completionTokens : undefined,
    totalTokens: sawUsage ? totalTokens : undefined,
  };
}

export async function runClaimsTurn(input: TurnInput): Promise<TurnResult> {
  const started = Date.now();
  const policy = getPolicy(input.policyNumber);
  const ctx: ToolContext = {
    sessionId: input.sessionId,
    policyNumber: input.policyNumber,
    attachments: input.attachments ?? [],
    steps: [],
    createdClaimIds: [],
  };
  let model = "deterministic-rules";
  let modelReply = "";
  let promptTokens: number | undefined;
  let completionTokens: number | undefined;
  let totalTokens: number | undefined;

  if (policy && llmConfigured()) {
    try {
      const loop = await runModelLoop(input, policy, ctx);
      model = loop.model;
      modelReply = loop.reply;
      promptTokens = loop.promptTokens;
      completionTokens = loop.completionTokens;
      totalTokens = loop.totalTokens;
    } catch (error) {
      const message = error instanceof Error ? error.message : "error";
      console.error(`LLM turn failed: ${message}`);
    }
  }

  const analysis = analyzeTranscript(input);
  let claim: Claim | null = null;
  let reply: string;
  let replySource: "model" | "rules" = "rules";

  if (analysis.kind === "ready" && policy) {
    const coverage = checkCoverage(analysis.facts, policy);
    const route = decideRoute(analysis.facts, coverage);
    const saved = saveClaim(input.sessionId, analysis.facts, coverage, route, input.attachments ?? []);
    claim = saved;
    ctx.steps.push({
      step: ctx.steps.length + 1,
      tool: "rules_engine",
      input: { peril: analysis.facts.peril, lossDate: analysis.facts.lossDate, injuries: analysis.facts.injuries },
      output: { claimId: saved.id, coverageResult: coverage.result, route: route.route, flags: saved.flags },
    });
    const templated = explainClaim(saved, policy, analysis.facts.asksAboutPayment);
    if (modelReply && modelReplyOk(modelReply, saved, policy, analysis.facts.asksAboutPayment)) {
      reply = modelReply;
      replySource = "model";
    } else {
      reply = templated;
    }
    deleteClaims(ctx.createdClaimIds.filter((id) => id !== saved.id));
  } else if (analysis.kind !== "ready") {
    reply = analysis.reply;
    deleteClaims(ctx.createdClaimIds);
    claim = null;
  } else {
    reply = "This session is not signed in to a policy I can read.";
    deleteClaims(ctx.createdClaimIds);
    claim = null;
  }

  if (policy) reply = scrubForeign(reply, policy);
  reply = guardReply(reply);

  await emitTrace({
    model,
    inputMessages: input.messages.map((message) => ({ role: message.role, content: message.content })),
    outputMessage: reply,
    latencyMs: Date.now() - started,
    sessionId: input.sessionId,
    promptTokens,
    completionTokens,
    totalTokens,
    toolCalls: ctx.steps,
    extra: { reply_source: replySource },
  });

  return { reply, claim };
}
