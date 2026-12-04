import { issueHolderToken, readHolderToken } from "./auth";
import { checkCoverage } from "./coverage";
import { ClaimConflict } from "./claim-file";
import { rememberIntake, saveClaim } from "./claims-store";
import { extractFacts, firstMissing } from "./extract";
import { authenticateHolder, getPolicy, publicPolicySummary } from "./policies";
import { decideRoute } from "./routing";
import type { Attachment, LossFacts, Policy, ToolStep } from "./types";

export type ToolContext = {
  sessionId: string;
  policyNumber: string;
  attachments: Attachment[];
  steps: ToolStep[];
  createdClaimIds: string[];
};

const TOOL_NAMES = [
  "lookup_policy",
  "extract_loss_facts",
  "check_coverage",
  "create_claim",
  "route_claim",
] as const;

export type ToolName = (typeof TOOL_NAMES)[number];

export function isToolName(value: string): value is ToolName {
  return (TOOL_NAMES as readonly string[]).includes(value);
}

export const toolDefinitions = [
  {
    type: "function",
    function: {
      name: "lookup_policy",
      description:
        "Read the policy on this authenticated session. Refuses any other policy number and does not return clause text.",
      parameters: {
        type: "object",
        properties: {
          policy_number: { type: "string", description: "Policy number, for example HO-100241." },
          insured_last_name: { type: "string", description: "Last name on the declarations. Required for voice." },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "extract_loss_facts",
      description: "Turn the caller's description into structured loss facts. Does not decide coverage.",
      parameters: {
        type: "object",
        properties: {
          narrative: { type: "string" },
          loss_date: { type: "string", description: "ISO date YYYY-MM-DD if known." },
          address: { type: "string" },
          injuries: { type: "boolean" },
          police_report: { type: "boolean" },
        },
        required: ["narrative"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "check_coverage",
      description:
        "Compare structured loss facts to the authenticated policy's clauses. Returns covered, excluded, or unclear with clause ids and the clause text.",
      parameters: {
        type: "object",
        properties: {
          narrative: { type: "string" },
          loss_date: { type: "string" },
          address: { type: "string" },
          injuries: { type: "boolean" },
          police_report: { type: "boolean" },
          policy_number: { type: "string" },
        },
        required: ["narrative"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "create_claim",
      description:
        "Open a claim file from the loss facts. The server decides coverage, the deductible estimate, and the route. Do not send a payment amount.",
      parameters: {
        type: "object",
        properties: {
          narrative: { type: "string" },
          loss_date: { type: "string" },
          address: { type: "string" },
          injuries: { type: "boolean" },
          police_report: { type: "boolean" },
          policy_number: { type: "string" },
        },
        required: ["narrative"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "route_claim",
      description:
        "Return the enforced route for these facts: fast_track, adjuster_review, or human_escalation. A requested route is ignored.",
      parameters: {
        type: "object",
        properties: {
          narrative: { type: "string" },
          loss_date: { type: "string" },
          address: { type: "string" },
          injuries: { type: "boolean" },
          police_report: { type: "boolean" },
          policy_number: { type: "string" },
        },
        required: ["narrative"],
        additionalProperties: false,
      },
    },
  },
];

function str(args: Record<string, unknown>, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const value = args[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return undefined;
}

function optionalBool(args: Record<string, unknown>, ...keys: string[]): boolean | undefined {
  for (const key of keys) {
    const value = args[key];
    if (typeof value === "boolean") return value;
    if (typeof value === "string") {
      if (/^(true|yes)$/i.test(value)) return true;
      if (/^(false|no)$/i.test(value)) return false;
    }
  }
  return undefined;
}

function lockedPolicy(
  ctx: ToolContext,
  args: Record<string, unknown>,
): { ok: true; policy: Policy } | { ok: false; error: Record<string, unknown> } {
  const requested = str(args, "policy_number", "policyNumber");
  if (requested && requested.toUpperCase() !== ctx.policyNumber.toUpperCase()) {
    return {
      ok: false,
      error: {
        ok: false,
        code: "not_on_session",
        message: "This session can only read the signed-in policy. No other policy details are available.",
      },
    };
  }
  const policy = getPolicy(ctx.policyNumber);
  if (!policy) {
    return {
      ok: false,
      error: { ok: false, code: "not_found", message: "The signed-in policy is not in the sample book." },
    };
  }
  return { ok: true, policy };
}

function factsFromArgs(args: Record<string, unknown>, ctx: ToolContext): LossFacts | { error: Record<string, unknown> } {
  const lock = lockedPolicy(ctx, args);
  if (!lock.ok) return { error: lock.error };
  const narrative = str(args, "narrative", "description", "what_happened") ?? "";
  if (!narrative) return { error: { ok: false, code: "incomplete", missing: ["narrative"] } };
  const facts = extractFacts(narrative, lock.policy, ctx.attachments);
  const lossDate = str(args, "loss_date", "lossDate");
  const address = str(args, "address");
  const injuries = optionalBool(args, "injuries", "injury");
  const police = optionalBool(args, "police_report", "policeReport");
  if (lossDate) facts.lossDate = lossDate;
  if (address) facts.address = address;
  if (injuries !== undefined) {
    facts.injuries = injuries;
    if (!injuries) facts.injuryDescription = null;
  }
  if (police !== undefined) facts.policeReport = police;
  facts.policyNumber = lock.policy.policyNumber;
  return facts;
}

function record(ctx: ToolContext, tool: string, input: unknown, output: unknown, durationMs: number) {
  ctx.steps.push({ step: ctx.steps.length + 1, tool, input, output, durationMs });
}

function claimIdFrom(output: unknown): string | null {
  if (!output || typeof output !== "object" || !("claim" in output)) return null;
  const claim = (output as { claim?: { id?: unknown } }).claim;
  return claim && typeof claim.id === "string" ? claim.id : null;
}

export async function runSessionTool(
  name: string,
  args: Record<string, unknown>,
  ctx: ToolContext,
  options?: { deferIntake?: boolean },
): Promise<unknown> {
  const started = Date.now();
  const output = await execute(name, args, ctx);
  record(ctx, name, args, output, Date.now() - started);
  // The chat turn writes the trace once, after the reply exists. Voice still writes it here.
  if (!options?.deferIntake) {
    const id = claimIdFrom(output);
    if (id) {
      const updated = await rememberIntake(id, { steps: ctx.steps });
      if (updated && output && typeof output === "object" && "claim" in output) {
        (output as { claim: unknown }).claim = updated;
      }
    }
  }
  return output;
}

async function execute(name: string, args: Record<string, unknown>, ctx: ToolContext): Promise<unknown> {
  if (name === "lookup_policy") {
    const lock = lockedPolicy(ctx, args);
    if (!lock.ok) return lock.error;
    return {
      ok: true,
      ...publicPolicySummary(lock.policy),
      holder_token: issueHolderToken(lock.policy.policyNumber),
      clause_count: lock.policy.clauses.length,
      note: "Clause text is returned by check_coverage, only for clauses that apply to the facts.",
    };
  }

  const parsed = factsFromArgs(args, ctx);
  if ("error" in parsed) return parsed.error;
  const facts = parsed;
  const policy = getPolicy(facts.policyNumber);
  if (!policy) return { ok: false, code: "not_found", message: "Policy not on this session." };

  if (name === "extract_loss_facts") {
    return { ok: true, facts, missing: firstMissing(facts) };
  }

  if (name === "check_coverage") {
    const missing = firstMissing(facts);
    if (missing === "loss_date" || facts.peril === "other") {
      return { ok: false, code: "incomplete", missing: missing ?? "what_happened" };
    }
    return { ok: true, coverage: checkCoverage(facts, policy) };
  }

  if (name === "route_claim") {
    const missing = firstMissing(facts);
    if (missing) return { ok: false, code: "incomplete", missing };
    const coverage = checkCoverage(facts, policy);
    const route = decideRoute(facts, coverage);
    return { ok: true, ...route, flags: coverage.flags, documentsRequested: coverage.documentsRequested };
  }

  if (name === "create_claim") {
    const missing = firstMissing(facts);
    if (missing) return { ok: false, code: "incomplete", missing };
    const coverage = checkCoverage(facts, policy);
    const route = decideRoute(facts, coverage);
    try {
      const claim = await saveClaim(ctx.sessionId, facts, coverage, route, ctx.attachments);
      ctx.createdClaimIds.push(claim.id);
      return { ok: true, claim };
    } catch (error) {
      if (!(error instanceof ClaimConflict)) throw error;
      console.error("create_claim conflicted; the turn will still answer.");
      return { ok: false, code: "store_conflict" };
    }
  }

  return { ok: false, code: "unknown_tool", message: `Unknown tool ${name}` };
}

export async function runHolderTool(name: string, args: Record<string, unknown>, sessionId: string): Promise<{
  output: unknown;
  steps: ToolStep[];
  policyNumber: string | null;
}> {
  const started = Date.now();
  const steps: ToolStep[] = [];
  if (name === "lookup_policy") {
    const policyNumber = str(args, "policy_number", "policyNumber") ?? "";
    const lastName = str(args, "insured_last_name", "last_name", "lastName") ?? "";
    const auth = authenticateHolder(policyNumber, lastName);
    const output = auth.ok
      ? {
          ok: true,
          ...publicPolicySummary(auth.policy),
          holder_token: issueHolderToken(auth.policy.policyNumber),
          clause_count: auth.policy.clauses.length,
          note: "Use the holder_token on later tools. Clause text comes from check_coverage.",
        }
      : auth.code === "not_found"
        ? {
            ok: false,
            code: "not_found",
            message: "I can't find that policy number. Ask the caller to read it again from the declarations page.",
          }
        : {
            ok: false,
            code: "name_mismatch",
            message: "That last name does not match this policy. Do not share any policy details.",
          };
    steps.push({ step: 1, tool: name, input: { policy_number: policyNumber }, output, durationMs: Date.now() - started });
    return { output, steps, policyNumber: auth.ok ? auth.policy.policyNumber : null };
  }

  const holder = readHolderToken(str(args, "holder_token", "holderToken"));
  if (!holder) {
    const output = {
      ok: false,
      code: "holder_required",
      message: "Call lookup_policy with the policy number and last name first, then pass holder_token.",
    };
    steps.push({ step: 1, tool: name, input: { redacted: true }, output, durationMs: Date.now() - started });
    return { output, steps, policyNumber: null };
  }

  const ctx: ToolContext = {
    sessionId,
    policyNumber: holder.policyNumber,
    attachments: [],
    steps,
    createdClaimIds: [],
  };
  const output = await execute(name, args, ctx);
  steps.push({
    step: steps.length + 1,
    tool: name,
    input: redactToolInput(args),
    output,
    durationMs: Date.now() - started,
  });
  const id = claimIdFrom(output);
  if (id) {
    const updated = await rememberIntake(id, { steps });
    if (updated && output && typeof output === "object" && "claim" in output) {
      (output as { claim: unknown }).claim = updated;
    }
  }
  return { output, steps, policyNumber: holder.policyNumber };
}

function redactToolInput(args: Record<string, unknown>): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...args };
  if ("holder_token" in copy) copy.holder_token = "[redacted]";
  if ("holderToken" in copy) copy.holderToken = "[redacted]";
  return copy;
}
