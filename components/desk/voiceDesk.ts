import { doneLabel, outcomeForStep, runningDetail, runningLabel } from "../../lib/tool-status";
import type { ChatTurn, PublicClaim, ToolTrace } from "./model";

export const VOICE_HANDLING_KEY = "voice-handling";
export const VOICE_SUMMARY_KEY = "voice-summary";

const DESK_TOOLS = new Set([
  "lookup_policy",
  "extract_loss_facts",
  "check_coverage",
  "create_claim",
  "route_claim",
]);

export type VoiceSignal =
  | { kind: "running"; id: string; name: string }
  | { kind: "result"; id: string; name: string; output?: unknown; isError?: boolean };

export function isDeskTool(name: string): boolean {
  return DESK_TOOLS.has(name);
}

export function isGoodbye(text: string): boolean {
  const cleaned = text
    .toLowerCase()
    .replace(/[!?.，,]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned || cleaned.length > 80) return false;
  if (
    /^(good\s*bye|bye|bye bye|goodbye now|that'?s all|thats all|that is all|i'?m done|i am done|we'?re done|were done|hang up|end the call|end call|that'?s everything|thanks that'?s all|thank you bye|thanks bye)$/.test(
      cleaned,
    )
  ) {
    return true;
  }
  return /\b(goodbye|bye bye|hang up|end the call)\b/.test(cleaned);
}

export function formatCallLength(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  if (minutes <= 0) return `${seconds}s`;
  return `${minutes}m ${seconds.toString().padStart(2, "0")}s`;
}

export function voiceSummary(ms: number, claimId: string | null | undefined): string {
  const length = formatCallLength(ms);
  if (claimId) return `Voice call · ${length} · Claim ${claimId} opened`;
  return `Voice call · ${length} · No claim opened`;
}

function parseOutput(output: unknown): Record<string, unknown> | null {
  let value = output;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    try {
      value = JSON.parse(trimmed) as unknown;
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function text(record: Record<string, unknown> | null, key: string): string {
  const value = record?.[key];
  return typeof value === "string" && value.trim() ? value.trim() : "";
}

function texts(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
}

function clauses(value: unknown): PublicClaim["citedClauses"] {
  if (!Array.isArray(value)) return [];
  const next: PublicClaim["citedClauses"] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const id = text(record, "id");
    const body = text(record, "text");
    if (!id || !body) continue;
    const title = text(record, "title");
    next.push(title ? { id, title, text: body } : { id, text: body });
  }
  return next;
}

function blank(policyNumber: string): PublicClaim {
  return {
    id: "",
    policyNumber,
    lossDate: "",
    address: "",
    peril: "",
    coverageResult: "",
    route: "",
    deductibleEstimate: null,
    deductibleNote: "",
    flags: [],
    documentsRequested: [],
    citedClauses: [],
  };
}

function toPublicClaim(record: Record<string, unknown>, policyNumber: string): PublicClaim | null {
  const id = text(record, "id");
  if (!id) return null;
  const deductible = record.deductibleEstimate;
  return {
    id,
    policyNumber: text(record, "policyNumber") || policyNumber,
    insuredName: text(record, "insuredName") || undefined,
    lossDate: text(record, "lossDate"),
    address: text(record, "address"),
    peril: text(record, "peril") || "other",
    coverageResult: text(record, "coverageResult"),
    route: text(record, "route"),
    deductibleEstimate: typeof deductible === "number" ? deductible : null,
    deductibleNote: text(record, "deductibleNote"),
    flags: texts(record.flags),
    documentsRequested: texts(record.documentsRequested),
    citedClauses: clauses(record.citedClauses),
    injuries: record.injuries === true,
  };
}

export function claimFromVoiceOutput(
  name: string,
  output: unknown,
  previous: PublicClaim | null,
  policyNumber: string,
): PublicClaim | null {
  const record = parseOutput(output);
  if (!record || record.ok !== true) return previous;
  if (name === "lookup_policy") return previous;
  if (name === "extract_loss_facts") {
    const facts = parseOutput(record.facts);
    if (!facts) return previous;
    const lossDate = text(facts, "lossDate");
    const address = text(facts, "address");
    const peril = text(facts, "peril");
    if (!lossDate && !address && !peril) return previous;
    const base = previous ?? blank(policyNumber);
    return {
      ...base,
      policyNumber: text(facts, "policyNumber") || base.policyNumber || policyNumber,
      lossDate: lossDate || base.lossDate,
      address: address || base.address,
      peril: peril || base.peril,
      injuries: facts.injuries === true ? true : base.injuries,
    };
  }
  if (name === "check_coverage") {
    const coverage = parseOutput(record.coverage);
    if (!coverage) return previous;
    const base = previous ?? blank(policyNumber);
    const nextClauses = clauses(coverage.clauses);
    const flags = texts(coverage.flags);
    const documents = texts(coverage.documentsRequested);
    const deductible = coverage.deductibleEstimate;
    return {
      ...base,
      coverageResult: text(coverage, "result") || base.coverageResult,
      citedClauses: nextClauses.length ? nextClauses : base.citedClauses,
      flags: flags.length ? flags : base.flags,
      documentsRequested: documents.length ? documents : base.documentsRequested,
      deductibleEstimate: typeof deductible === "number" ? deductible : base.deductibleEstimate,
      deductibleNote: text(coverage, "deductibleNote") || base.deductibleNote,
    };
  }
  if (name === "create_claim") {
    const claim = parseOutput(record.claim);
    return (claim && toPublicClaim(claim, policyNumber)) || previous;
  }
  if (name === "route_claim") {
    const route = text(record, "route");
    const flags = texts(record.flags);
    const documents = texts(record.documentsRequested);
    if (!route && !flags.length && !documents.length) return previous;
    const base = previous ?? blank(policyNumber);
    return {
      ...base,
      route: route || base.route,
      flags: flags.length ? flags : base.flags,
      documentsRequested: documents.length ? documents : base.documentsRequested,
    };
  }
  return previous;
}

export function routeClaimReady(name: string, output: unknown): boolean {
  if (name !== "route_claim") return false;
  const record = parseOutput(output);
  return record?.ok === true && Boolean(text(record, "route"));
}

function placeholderDetail(name: string, isError: boolean): string {
  if (isError) return "The step failed.";
  return runningDetail(name);
}

function isPlaceholder(step: ToolTrace): boolean {
  return step.detail === runningDetail(step.name) || step.detail === "The step failed." || step.detail === "Finished.";
}

function resultStep(signal: Extract<VoiceSignal, { kind: "result" }>): ToolTrace {
  if (signal.output === undefined) {
    return {
      id: signal.id,
      name: signal.name,
      label: doneLabel(signal.name),
      detail: placeholderDetail(signal.name, Boolean(signal.isError)),
      status: signal.isError ? "error" : "done",
      emphasis: signal.isError ? "bad" : "neutral",
    };
  }
  const outcome = outcomeForStep({ tool: signal.name, output: parseOutput(signal.output) ?? signal.output }, []);
  return {
    id: signal.id,
    name: signal.name,
    label: outcome.label,
    detail: outcome.detail,
    status: outcome.status,
    emphasis: outcome.emphasis,
  };
}

function replaceAt(tools: ToolTrace[], index: number, step: ToolTrace): ToolTrace[] {
  const next = tools.slice();
  next[index] = { ...step, id: tools[index]?.id || step.id };
  return next;
}

export function applyVoiceSignal(
  tools: ToolTrace[],
  claim: PublicClaim | null,
  policyNumber: string,
  signal: VoiceSignal,
): { tools: ToolTrace[]; claim: PublicClaim | null; routeComplete: boolean } {
  if (!isDeskTool(signal.name)) {
    return { tools, claim, routeComplete: false };
  }
  if (signal.kind === "running") {
    if (tools.some((step) => step.id === signal.id || (step.name === signal.name && step.status === "running"))) {
      return { tools, claim, routeComplete: false };
    }
    const recentResult = tools.slice(-3).some((step) => step.name === signal.name && step.status !== "running");
    if (recentResult) return { tools, claim, routeComplete: false };
    return {
      tools: [
        ...tools,
        {
          id: signal.id,
          name: signal.name,
          label: runningLabel(signal.name),
          detail: runningDetail(signal.name),
          status: "running",
          emphasis: "neutral",
        },
      ],
      claim,
      routeComplete: false,
    };
  }

  const step = resultStep(signal);
  const runningAt = tools.findIndex((item) => item.name === signal.name && (item.status === "running" || item.id === signal.id));
  let nextTools: ToolTrace[];
  if (runningAt >= 0) {
    nextTools = replaceAt(tools, runningAt, step);
  } else {
    const same = tools.findIndex((item) => item.name === signal.name && item.detail === step.detail && item.status === step.status);
    if (same >= 0) {
      nextTools = tools;
    } else {
      const placeholder = tools.findIndex((item) => item.name === signal.name && isPlaceholder(item));
      if (placeholder >= 0 && !isPlaceholder(step)) nextTools = replaceAt(tools, placeholder, step);
      else nextTools = [...tools, step];
    }
  }
  const nextClaim =
    signal.output === undefined ? claim : claimFromVoiceOutput(signal.name, signal.output, claim, policyNumber);
  return {
    tools: nextTools,
    claim: nextClaim,
    routeComplete: routeClaimReady(signal.name, signal.output),
  };
}

export function withVoiceTools(turns: ChatTurn[], tools: ToolTrace[], claim: PublicClaim | null, live: boolean): ChatTurn[] {
  if (!tools.length && !claim) return turns;
  const card: ChatTurn = {
    role: "assistant",
    content: "",
    voiceKey: VOICE_HANDLING_KEY,
    tools,
    claim: claim ?? undefined,
    streaming: live,
    stepsSettled: !live,
  };
  const index = turns.findIndex((turn) => turn.voiceKey === VOICE_HANDLING_KEY);
  if (index < 0) return [...turns, card];
  const next = turns.slice();
  next[index] = { ...next[index], ...card, content: next[index]?.content ?? "" };
  return next;
}

export function finishVoiceTurns(turns: ChatTurn[], summary: string, note?: string): ChatTurn[] {
  const settled = turns.map((turn) =>
    turn.voiceKey === VOICE_HANDLING_KEY ? { ...turn, streaming: false, stepsSettled: true } : turn,
  );
  if (settled.some((turn) => turn.voiceKey === VOICE_SUMMARY_KEY)) return settled;
  return [
    ...settled,
    {
      role: "assistant",
      content: summary,
      voiceKey: VOICE_SUMMARY_KEY,
      note,
      stepsSettled: true,
    },
  ];
}
