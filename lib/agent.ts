import { ClaimConflict } from "./claim-file";
import { buildClaim, deleteClaims, rememberIntake, saveClaim } from "./claims-store";
import { checkCoverage } from "./coverage";
import { explainClaim } from "./explain";
import { guardReply, mentionsToken, matchesWithoutNegation, replyPromisesPayment } from "./guard";
import { analyzeTranscript } from "./intake";
import { assistantText, chatComplete, chatCompleteStream, llmConfigured, llmModel, type ChatCompletion } from "./llm";
import { getPolicy, policies } from "./policies";
import { emitTrace } from "./prism";
import type { TraceReceipt, TraceSending } from "./trace-status";
import { safetyTraceFields } from "./safety-types";
import { decideRoute } from "./routing";
import type { StreamEvent } from "./stream-events";
import { doneLabel, outcomeForStep, presentSteps, runningDetail, runningLabel, stepsForCard, type PublicStep } from "./tool-status";
import { runSessionTool, toolDefinitions, type ToolContext } from "./tools";
import type { ChatMessage, Claim, Policy, TurnInput, TurnResult } from "./types";

const HARD_RULES = `Hard rules:
- Never promise payment. Never say the claim is approved or denied. A notice of loss is not a payment decision.
- Injuries, a suspected issue, or a loss the clauses do not answer must route to human_escalation. The tools decide. Do not soften the route.
- A missing police report on a theft leaves coverage unclear, requests that document, and routes to adjuster_review, unless an injury or suspected issue is also present.
- A loss date outside the policy period is flagged outside_policy_period. Say that it is flagged. Do not call it covered.
- Read only the authenticated policy. If the person names any other policy number, refuse. Do not quote anyone else's clauses, limits, or deductibles.
- Quote clause ids and clause sentences only from tool results. Do not invent policy language.`;

function systemPrompt(policy: Policy): string {
  return `You are the Covey claims intake agent. You take a first notice of loss for the signed-in homeowner and then explain what happens next, in plain language.

Authenticated policy: ${policy.policyNumber}
Named insured: ${policy.namedInsured}
Premises: ${policy.premisesAddress}
Policy period: ${policy.periodStart} through ${policy.periodEnd}

When they are reporting a loss, call the tools in this order: lookup_policy, extract_loss_facts, check_coverage, create_claim, route_claim. Then explain the tool result. If a required fact is missing, ask for that one fact instead of opening a file.

If they are not reporting a loss — what the policy covers, how a claim works, or small talk — answer in your own words. Do not call tools. You may call lookup_policy only when you need the signed-in policy summary. Do not ask them to describe a loss unless they are trying to report one.

${HARD_RULES}`;
}

function comparable(text: string): string {
  return text.replace(/\s+/g, " ").trim();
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
  return out;
}

const PAYMENT_DISCLAIMER =
  /promise(?: of)? payment|payment decision|not an approval|can(?:not|'t| not) approve|will not (?:approve|promise)|won'?t promise|not (?:approved|denied)|neither approved nor denied/i;

function acceptable(reply: string, claim: Claim, policy: Policy): boolean {
  if (!reply.trim()) return false;
  if (replyPromisesPayment(reply)) return false;
  if (!mentionsToken(reply, claim.id)) return false;
  const primary = claim.citedClauses[0];
  if (primary && !mentionsToken(reply, primary.id)) return false;
  if (comparable(scrubForeign(reply, policy)) !== comparable(reply)) return false;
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
  streamedText: string;
  model: string;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
};

type ToolUpdate = Extract<StreamEvent, { type: "tool" }>;

type ModelHooks = {
  signal?: AbortSignal;
  stream?: boolean;
  onDelta?: (text: string) => void;
  onReset?: () => void;
  onTool?: (tool: ToolUpdate) => void;
};

function abortError(): Error {
  const error = new Error("aborted");
  error.name = "AbortError";
  return error;
}

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw abortError();
}

function isAbort(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  return error instanceof Error && error.name === "AbortError";
}

function pause(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError());
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError());
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function makeContext(input: TurnInput): ToolContext {
  return {
    sessionId: input.sessionId,
    policyNumber: input.policyNumber,
    attachments: input.attachments ?? [],
    steps: [],
    createdClaimIds: [],
  };
}

function toolUpdate(id: string, name: string, status: ToolUpdate["status"], detail: string): ToolUpdate {
  const outcome =
    status === "running"
      ? null
      : outcomeForStep({ tool: name, output: {} }, []);
  return {
    type: "tool",
    id,
    name,
    label: status === "running" ? runningLabel(name) : (outcome?.label ?? doneLabel(name)),
    status,
    detail,
    emphasis: status === "running" ? "neutral" : outcome?.emphasis,
  };
}

async function runModelLoop(input: TurnInput, policy: Policy, ctx: ToolContext, hooks?: ModelHooks): Promise<LoopResult> {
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
  let answerForwarded = "";

  // The prompt asks for five tools, then an answer. Eight rounds covers that plus one retry.
  for (let round = 0; round < 8; round += 1) {
    throwIfAborted(hooks?.signal);
    let content = "";
    let toolCalls: Array<{ id: string; function?: { name?: string; arguments?: string } }> = [];
    let blockText = false;
    const announced = new Set<string>();

    const noteUsage = (usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number }) => {
      if (!usage) return;
      sawUsage = true;
      promptTokens += usage.prompt_tokens ?? 0;
      completionTokens += usage.completion_tokens ?? 0;
      totalTokens += usage.total_tokens ?? 0;
    };

    if (hooks?.stream) {
      const streamed = await chatCompleteStream(
        { model: llmModel(), messages, tools: toolDefinitions },
        {
          signal: hooks.signal,
          onContentDelta: (text) => {
            if (blockText || !text) return;
            answerForwarded += text;
            hooks.onDelta?.(text);
          },
          onToolName: (index, name) => {
            blockText = true;
            if (answerForwarded) {
              answerForwarded = "";
              hooks.onReset?.();
            }
            const id = `${round}:${index}`;
            if (announced.has(id)) return;
            announced.add(id);
            hooks.onTool?.(toolUpdate(id, name, "running", runningDetail(name)));
          },
        },
      );
      content = streamed.message.content;
      toolCalls = streamed.message.tool_calls ?? [];
      noteUsage(streamed.usage);
    } else {
      const completion: ChatCompletion = await chatComplete({
        model: llmModel(),
        messages,
        tools: toolDefinitions,
      });
      noteUsage(completion.usage);
      const message = completion.choices?.[0]?.message;
      if (!message) break;
      content = assistantText(message.content);
      toolCalls = message.tool_calls ?? [];
    }

    if (!toolCalls.length) {
      reply = content || answerForwarded;
      break;
    }

    if (answerForwarded) {
      answerForwarded = "";
      hooks?.onReset?.();
    }

    messages.push({
      role: "assistant",
      content: content || null,
      tool_calls: toolCalls,
    });
    for (let index = 0; index < toolCalls.length; index += 1) {
      const call = toolCalls[index];
      if (!call) continue;
      const name = call.function?.name || "unknown";
      const id = `${round}:${index}`;
      if (hooks?.stream && !announced.has(id)) {
        announced.add(id);
        hooks.onTool?.(toolUpdate(id, name, "running", runningDetail(name)));
      }
      if (hooks?.stream) await pause(80, hooks.signal);
      let args: Record<string, unknown> = {};
      try {
        args = JSON.parse(call.function?.arguments || "{}") as Record<string, unknown>;
      } catch {
        args = {};
      }
      const output = await runSessionTool(name, args, ctx, { deferIntake: true });
      messages.push({
        role: "tool",
        tool_call_id: call.id,
        content: JSON.stringify(output),
      });
      const view = outcomeForStep({ tool: name, output }, ctx.steps);
      if (hooks?.stream || hooks?.onTool) {
        hooks?.onTool?.({
          type: "tool",
          id,
          name,
          label: view.label,
          status: view.status,
          detail: view.detail,
          emphasis: view.emphasis,
        });
      }
    }
  }

  return {
    reply,
    streamedText: answerForwarded,
    model: llmModel(),
    promptTokens: sawUsage ? promptTokens : undefined,
    completionTokens: sawUsage ? completionTokens : undefined,
    totalTokens: sawUsage ? totalTokens : undefined,
  };
}

type Composed = {
  reply: string;
  claim: Claim | null;
  replySource: "model" | "rules";
};

async function ignoreStoreConflict(work: () => Promise<unknown>) {
  try {
    await work();
  } catch (error) {
    if (!(error instanceof ClaimConflict)) throw error;
    console.error("Claim save conflicted; the reply will still go out.");
  }
}

async function composeTurn(input: TurnInput, policy: Policy | undefined, ctx: ToolContext, modelReply: string): Promise<Composed> {
  const analysis = analyzeTranscript(input);
  let claim: Claim | null = null;
  let reply: string;
  let replySource: "model" | "rules" = "rules";
  let filedId: string | null = null;
  let filedTranscript: ChatMessage[] | null = null;

  if (analysis.kind === "ready" && policy) {
    const rulesStarted = Date.now();
    const coverage = checkCoverage(analysis.facts, policy);
    const route = decideRoute(analysis.facts, coverage);
    const transcript = input.messages.filter((message) => message.role === "user" || message.role === "assistant");
    let saved: Claim;
    let persisted = true;
    try {
      saved = await saveClaim(input.sessionId, analysis.facts, coverage, route, input.attachments ?? [], {
        transcript,
      });
    } catch (error) {
      if (!(error instanceof ClaimConflict)) throw error;
      console.error("Claim save conflicted; the reply will still go out.");
      persisted = false;
      saved = buildClaim(
        ctx.createdClaimIds[0] ?? "CLM-pending",
        input.sessionId,
        analysis.facts,
        policy.namedInsured,
        coverage,
        route,
        input.attachments ?? [],
        new Date().toISOString(),
      );
    }
    claim = saved;
    filedId = persisted ? saved.id : null;
    filedTranscript = [...transcript, { role: "assistant", content: "" }];
    ctx.steps.push({
      step: ctx.steps.length + 1,
      tool: "rules_engine",
      input: { peril: analysis.facts.peril, lossDate: analysis.facts.lossDate, injuries: analysis.facts.injuries },
      output: { claimId: saved.id, coverageResult: coverage.result, route: route.route, flags: saved.flags },
      durationMs: Date.now() - rulesStarted,
    });
    const templated = explainClaim(saved, policy, analysis.facts.asksAboutPayment);
    if (modelReply && modelReplyOk(modelReply, saved, policy, analysis.facts.asksAboutPayment)) {
      reply = modelReply;
      replySource = "model";
    } else {
      reply = templated;
    }
    await ignoreStoreConflict(() => deleteClaims(ctx.createdClaimIds.filter((id) => id !== saved.id)));
  } else if (analysis.kind !== "ready") {
    if (modelReply.trim()) {
      reply = modelReply;
      replySource = "model";
    } else {
      reply = analysis.reply;
    }
    await ignoreStoreConflict(() => deleteClaims(ctx.createdClaimIds));
    claim = null;
  } else {
    reply = "This session is not signed in to a policy I can read.";
    await ignoreStoreConflict(() => deleteClaims(ctx.createdClaimIds));
    claim = null;
  }

  if (policy) reply = scrubForeign(reply, policy);
  reply = guardReply(reply);
  if (filedId && filedTranscript) {
    const last = filedTranscript[filedTranscript.length - 1];
    if (last) last.content = reply;
    try {
      const filed = await rememberIntake(filedId, { steps: ctx.steps, transcript: filedTranscript });
      if (filed) claim = filed;
    } catch (error) {
      if (!(error instanceof ClaimConflict)) throw error;
      console.error("Claim save conflicted; the reply will still go out.");
    }
  }
  return { reply, claim, replySource };
}

function sameWords(left: string, right: string): boolean {
  return comparable(left) === comparable(right);
}

async function traceTurn(input: {
  model: string;
  messages: TurnInput["messages"];
  reply: string;
  started: number;
  sessionId: string;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  toolCalls: ToolContext["steps"];
  replySource: string;
  aborted?: boolean;
  safety?: TurnInput["safety"];
  onSending?: (preview: TraceSending) => void;
}): Promise<TraceReceipt> {
  const safety = input.safety ? safetyTraceFields(input.safety.scenarioId) : undefined;
  return emitTrace({
    model: input.model,
    inputMessages: input.messages.map((message) => ({ role: message.role, content: message.content })),
    outputMessage: input.reply,
    latencyMs: Date.now() - input.started,
    sessionId: input.sessionId,
    promptTokens: input.promptTokens,
    completionTokens: input.completionTokens,
    totalTokens: input.totalTokens,
    toolCalls: input.toolCalls,
    extra: {
      reply_source: input.replySource,
      ...(input.aborted ? { aborted: true } : {}),
      ...(safety ?? {}),
    },
  }, input.onSending ? { onSending: input.onSending } : undefined);
}

export async function runClaimsTurn(input: TurnInput): Promise<TurnResult & { steps: PublicStep[]; trace: TraceReceipt }> {
  const started = Date.now();
  const policy = getPolicy(input.policyNumber);
  const ctx = makeContext(input);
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

  const composed = await composeTurn(input, policy, ctx, modelReply);
  const trace = await traceTurn({
    model,
    messages: input.messages,
    reply: composed.reply,
    started,
    sessionId: input.sessionId,
    promptTokens,
    completionTokens,
    totalTokens,
    toolCalls: ctx.steps,
    replySource: composed.replySource,
    safety: input.safety,
  });
  return { reply: composed.reply, claim: composed.claim, steps: stepsForCard(presentSteps(ctx.steps)), trace };
}

class AsyncQueue<T> {
  private items: T[] = [];
  private waiters: Array<(result: IteratorResult<T>) => void> = [];
  private closed = false;

  push(item: T) {
    if (this.closed) return;
    const waiter = this.waiters.shift();
    if (waiter) waiter({ value: item, done: false });
    else this.items.push(item);
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    while (this.waiters.length) {
      const waiter = this.waiters.shift();
      waiter?.({ value: undefined as T, done: true });
    }
  }

  next(): Promise<IteratorResult<T>> {
    const nextItem = this.items.shift();
    if (nextItem !== undefined) return Promise.resolve({ value: nextItem, done: false });
    if (this.closed) return Promise.resolve({ value: undefined as T, done: true });
    return new Promise((resolve) => this.waiters.push(resolve));
  }
}

async function* chunkText(text: string, signal?: AbortSignal): AsyncGenerator<string> {
  const size = 32;
  for (let index = 0; index < text.length; ) {
    throwIfAborted(signal);
    let end = Math.min(text.length, index + size);
    if (end < text.length) {
      const space = text.lastIndexOf(" ", end);
      const newline = text.lastIndexOf("\n", end);
      const breakAt = Math.max(space, newline);
      if (breakAt > index + 12) end = breakAt + 1;
    }
    if (end <= index) end = Math.min(text.length, index + 1);
    yield text.slice(index, end);
    index = end;
    if (index < text.length) await pause(14, signal);
  }
}

export async function* streamClaimsTurn(input: TurnInput, signal?: AbortSignal): AsyncGenerator<StreamEvent> {
  const queue = new AsyncQueue<StreamEvent>();
  const task = produceClaimsStream(input, signal, queue).finally(() => queue.close());
  try {
    while (true) {
      const next = await queue.next();
      if (next.done) break;
      yield next.value;
    }
    await task;
  } catch (error) {
    if (!isAbort(error, signal)) throw error;
  }
}

async function produceClaimsStream(input: TurnInput, signal: AbortSignal | undefined, queue: AsyncQueue<StreamEvent>) {
  const started = Date.now();
  const policy = getPolicy(input.policyNumber);
  const ctx = makeContext(input);
  let model = "deterministic-rules";
  let modelReply = "";
  let streamedText = "";
  let promptTokens: number | undefined;
  let completionTokens: number | undefined;
  let totalTokens: number | undefined;
  let composed: Composed | null = null;

  let tracedReceipt: TraceReceipt | null = null;
  const tracePartial = async (reply: string, replySource: string, aborted: boolean) => {
    if (tracedReceipt) return tracedReceipt;
    const receipt = await traceTurn({
      model,
      messages: input.messages,
      reply,
      started,
      sessionId: input.sessionId,
      promptTokens,
      completionTokens,
      totalTokens,
      toolCalls: ctx.steps,
      replySource,
      aborted,
      safety: input.safety,
      onSending: (preview) => queue.push({ type: "trace", trace: preview }),
    });
    tracedReceipt = receipt;
    queue.push({ type: "trace", trace: receipt });
    return receipt;
  };

  const heldLookups: Array<Extract<StreamEvent, { type: "tool" }>> = [];
  let progressed = false;
  let showedLive = false;

  const publishTool = (tool: Extract<StreamEvent, { type: "tool" }>) => {
    if (tool.name === "rules_engine") {
      if (!progressed) return;
      queue.push(tool);
      return;
    }
    if (!progressed && tool.name === "lookup_policy") {
      heldLookups.push(tool);
      return;
    }
    if (tool.name !== "lookup_policy") {
      progressed = true;
      for (const held of heldLookups) queue.push(held);
      heldLookups.length = 0;
    }
    queue.push(tool);
  };

  try {
    queue.push({ type: "status", phase: "thinking" });
    if (policy && llmConfigured()) {
      try {
        const loop = await runModelLoop(input, policy, ctx, {
          stream: true,
          signal,
          onDelta: (text) => {
            streamedText += text;
            if (progressed) return;
            showedLive = true;
            queue.push({ type: "delta", text });
          },
          onReset: () => {
            streamedText = "";
            if (!showedLive) return;
            showedLive = false;
            queue.push({ type: "reset" });
          },
          onTool: (tool) => {
            const was = progressed;
            publishTool(tool);
            if (!was && progressed && showedLive) {
              streamedText = "";
              showedLive = false;
              queue.push({ type: "reset" });
            }
          },
        });
        model = loop.model;
        modelReply = loop.reply;
        streamedText = loop.streamedText;
        promptTokens = loop.promptTokens;
        completionTokens = loop.completionTokens;
        totalTokens = loop.totalTokens;
      } catch (error) {
        if (isAbort(error, signal)) throw error;
        const message = error instanceof Error ? error.message : "error";
        console.error(`LLM turn failed: ${message}`);
      }
    }

    throwIfAborted(signal);
    const filing = Boolean(policy && progressed && analyzeTranscript(input).kind === "ready");
    if (filing) {
      queue.push(toolUpdate("rules-engine", "rules_engine", "running", runningDetail("rules_engine")));
      await pause(120, signal);
    }
    composed = await composeTurn(input, policy, ctx, modelReply);
    if (filing) {
      const rules = [...ctx.steps].reverse().find((step) => step.tool === "rules_engine");
      if (rules) {
        const view = outcomeForStep(rules, ctx.steps);
        queue.push({
          type: "tool",
          id: "rules-engine",
          name: "rules_engine",
          label: view.label,
          status: view.status,
          detail: view.detail,
          emphasis: view.emphasis,
        });
        await pause(40, signal);
      }
    }

    const finalReply = composed.reply;
    const liveAnswer = showedLive && !progressed;
    if (liveAnswer && streamedText !== finalReply) {
      queue.push({
        type: "replace",
        text: finalReply,
        note: sameWords(streamedText, finalReply) ? undefined : "Adjusted for the file.",
      });
    } else if (!liveAnswer) {
      queue.push({ type: "reply_start" });
      for await (const piece of chunkText(finalReply, signal)) {
        queue.push({ type: "delta", text: piece });
      }
    }

    const trace = await tracePartial(finalReply, composed.replySource, false);
    queue.push({
      type: "done",
      reply: finalReply,
      claim: composed.claim,
      steps: stepsForCard(presentSteps(ctx.steps)),
      trace,
    });
  } catch (error) {
    if (isAbort(error, signal)) {
      const reply = composed?.reply ?? guardReply(policy ? scrubForeign(streamedText, policy) : streamedText);
      await tracePartial(reply, composed?.replySource ?? "partial", true);
      return;
    }
    console.error(`Claims stream failed: ${error instanceof Error ? error.message : "error"}`);
    if (error instanceof ClaimConflict) {
      const fallback = composed?.reply?.trim()
        ? composed.reply
        : guardReply(policy ? scrubForeign(modelReply || streamedText, policy) : modelReply || streamedText);
      const reply = fallback.trim()
        ? fallback
        : "I have the notice. A person will read the file. This is not an approval or a denial.";
      try {
        const trace = await tracePartial(reply, composed?.replySource ?? "rules", false);
        queue.push({
          type: "done",
          reply,
          claim: composed?.claim ?? null,
          steps: stepsForCard(presentSteps(ctx.steps)),
          trace,
        });
        return;
      } catch {
        // The receipt failed. The desk still needs a finished turn below.
      }
    }
    queue.push({ type: "error", message: "The desk could not finish that reply." });
  }
}
