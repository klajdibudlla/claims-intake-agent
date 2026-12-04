import { checkCoverage } from "./coverage";
import { ClaimConflict, claimStoreMode, readPersisted, writePersisted, type PersistedClaims } from "./claim-file";
import { applyAdjusterDecision, type DecisionActor, type DecisionInput, type DecisionResult } from "./decisions";
import { getPolicy } from "./policies";
import { decideRoute, explainRoute } from "./routing";
import { outcomeForStep } from "./tool-status";
import { sanitizeTraceReceipt, type TraceReceipt } from "./trace-status";
import type {
  Attachment,
  AuditEvent,
  ChatMessage,
  Claim,
  ClaimStatus,
  ClaimTraceStep,
  CoverageDecision,
  CustomerUpdate,
  HumanDecision,
  LossFacts,
  Peril,
  Route,
  RouteDecision,
  ToolStep,
} from "./types";

type FileShape = { claims: Claim[]; seq: number };

const PERILS: readonly Peril[] = ["sudden_pipe_burst", "gradual_leak", "flood", "wind_hail", "theft", "fire", "other"];
const ROUTES: readonly Route[] = ["fast_track", "adjuster_review", "human_escalation"];
const STATUSES: readonly ClaimStatus[] = ["submitted", "in_review", "info_requested", "approved", "denied"];

export type IntakeContext = {
  transcript?: ChatMessage[];
};

let chain: Promise<void> = Promise.resolve();

function enqueue<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn, fn);
  chain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

const STORE_ATTEMPTS = 5;

function backoffMs(attempt: number): number {
  const base = 20 * (attempt + 1);
  return base + Math.floor(Math.random() * 15);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

type StoredMutation<T> = { value: T; persist: boolean };

/**
 * Re-read the blob and re-apply the mutation when another region wins the etag.
 * enqueue only orders writers on this instance. Chat and voice run in different regions.
 */
async function mutateStore<T>(mutate: (file: FileShape) => StoredMutation<T> | Promise<StoredMutation<T>>): Promise<T> {
  return enqueue(async () => {
    let fresh = false;
    for (let attempt = 0; attempt < STORE_ATTEMPTS; attempt += 1) {
      let loaded: Awaited<ReturnType<typeof readPersisted>>;
      try {
        loaded = await readPersisted(fresh ? { fresh: true } : undefined);
      } catch (error) {
        if (!(error instanceof ClaimConflict) || attempt === STORE_ATTEMPTS - 1) throw error;
        fresh = true;
        await delay(backoffMs(attempt));
        continue;
      }
      fresh = false;
      const file = fromPersisted(loaded.file);
      ensureSeeds(file);
      const result = await mutate(file);
      if (!result.persist) return result.value;
      try {
        await commit(file, loaded.etag, loaded.degraded);
        return result.value;
      } catch (error) {
        if (!(error instanceof ClaimConflict) || attempt === STORE_ATTEMPTS - 1) throw error;
        fresh = true;
        await delay(backoffMs(attempt));
      }
    }
    throw new ClaimConflict();
  });
}

function asPeril(value: unknown): Peril {
  return PERILS.find((item) => item === value) ?? "other";
}

function asRoute(value: unknown): Route {
  return ROUTES.find((item) => item === value) ?? "adjuster_review";
}

function asStatus(value: unknown): ClaimStatus {
  return STATUSES.find((item) => item === value) ?? "submitted";
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function clip(value: string, max: number): string {
  return value.length > max ? value.slice(0, max) : value;
}

function clipTranscript(messages: ChatMessage[] | undefined): Claim["transcript"] {
  if (!messages?.length) return [];
  const turns: Claim["transcript"] = [];
  for (const message of messages) {
    if (message.role !== "user" && message.role !== "assistant") continue;
    if (typeof message.content !== "string" || !message.content.trim()) continue;
    turns.push({ role: message.role, content: clip(message.content, 4000) });
    if (turns.length >= 40) break;
  }
  return turns;
}

function chooseTranscript(existing: Claim["transcript"], incoming: ChatMessage[] | undefined, narrative: string): Claim["transcript"] {
  const next = clipTranscript(incoming);
  if (next.length >= existing.length && next.length > 0) return next;
  if (existing.length) return existing;
  if (next.length) return next;
  return narrative ? [{ role: "user", content: clip(narrative, 4000) }] : [];
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

function normalizeDecision(value: unknown): HumanDecision | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Partial<HumanDecision>;
  if (record.outcome !== "approved" && record.outcome !== "denied") return null;
  return {
    outcome: record.outcome,
    adjusterId: text(record.adjusterId),
    adjusterName: text(record.adjusterName) || "Adjuster",
    at: text(record.at),
    reason: text(record.reason),
  };
}

function normalizeAudit(value: unknown): AuditEvent[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const record = item as Partial<AuditEvent>;
    if (
      record.action !== "approve" &&
      record.action !== "deny" &&
      record.action !== "request_info" &&
      record.action !== "escalate"
    ) {
      return [];
    }
    return [
      {
        id: text(record.id) || "aud",
        at: text(record.at),
        actorId: text(record.actorId),
        actorName: text(record.actorName) || "Adjuster",
        action: record.action,
        reason: text(record.reason),
        documents: stringList(record.documents),
      },
    ];
  });
}

function normalizeUpdates(value: unknown): CustomerUpdate[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const record = item as Partial<CustomerUpdate>;
    if (typeof record.text !== "string" || !record.text.trim()) return [];
    const trace = sanitizeTraceReceipt(record.trace);
    return [{ id: text(record.id) || "upd", at: text(record.at), text: record.text, ...(trace ? { trace } : {}) }];
  });
}

function normalizeTrace(value: unknown): ClaimTraceStep[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item, index) => {
    if (!item || typeof item !== "object") return [];
    const record = item as Partial<ClaimTraceStep>;
    return [
      {
        step: typeof record.step === "number" ? record.step : index + 1,
        tool: text(record.tool) || "step",
        label: text(record.label) || "Step",
        detail: text(record.detail),
      },
    ];
  });
}

function normalizeTranscript(value: unknown): Claim["transcript"] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const record = item as { role?: unknown; content?: unknown };
    if ((record.role !== "user" && record.role !== "assistant") || typeof record.content !== "string") return [];
    return [{ role: record.role, content: clip(record.content, 4000) }];
  });
}

function normalizeClaim(raw: unknown): Claim | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Partial<Claim>;
  if (typeof record.id !== "string" || !record.id || typeof record.sessionId !== "string") return null;
  const clauses = Array.isArray(record.citedClauses) ? record.citedClauses.filter((clause) => clause && typeof clause.id === "string" && typeof clause.text === "string") : [];
  const attachments = Array.isArray(record.attachments)
    ? record.attachments.flatMap((file) => {
        if (!file || typeof file.name !== "string") return [];
        return [{ name: file.name, mime: text(file.mime) || "application/octet-stream", size: typeof file.size === "number" ? file.size : 0 }];
      })
    : [];
  return {
    id: record.id,
    sessionId: record.sessionId,
    policyNumber: text(record.policyNumber),
    insuredName: text(record.insuredName) || "Policyholder",
    lossDate: text(record.lossDate),
    address: text(record.address),
    narrative: text(record.narrative),
    peril: asPeril(record.peril),
    damageDescription: text(record.damageDescription),
    injuries: record.injuries === true,
    coverageResult: record.coverageResult === "covered" || record.coverageResult === "excluded" || record.coverageResult === "unclear" ? record.coverageResult : "unclear",
    citedClauses: clauses,
    flags: stringList(record.flags),
    documentsRequested: stringList(record.documentsRequested),
    deductibleEstimate: typeof record.deductibleEstimate === "number" ? record.deductibleEstimate : null,
    deductibleNote: text(record.deductibleNote),
    route: asRoute(record.route),
    routeReasons: stringList(record.routeReasons),
    rationale: text(record.rationale),
    attachments,
    createdAt: text(record.createdAt) || new Date(0).toISOString(),
    status: asStatus(record.status),
    audit: normalizeAudit(record.audit),
    updates: normalizeUpdates(record.updates),
    transcript: normalizeTranscript(record.transcript),
    trace: normalizeTrace(record.trace),
    decision: normalizeDecision(record.decision),
    seed: record.seed === true,
  };
}

function claimNumber(id: string): number {
  const match = /^CLM-(\d+)$/.exec(id);
  return match ? Number(match[1]) : 0;
}

function withSeq(file: FileShape): FileShape {
  const max = file.claims.reduce((highest, claim) => Math.max(highest, claimNumber(claim.id)), file.seq);
  file.seq = Math.max(file.seq, max);
  return file;
}

function seedTrace(claim: Claim): ClaimTraceStep[] {
  const clause = claim.citedClauses[0];
  return [
    { step: 1, tool: "lookup_policy", label: "Found your policy", detail: `${claim.insuredName} · ${claim.policyNumber}` },
    { step: 2, tool: "extract_loss_facts", label: "Understood what happened", detail: `${claim.peril.replaceAll("_", " ")} on ${claim.lossDate}` },
    {
      step: 3,
      tool: "check_coverage",
      label: "Checked your coverage",
      detail: clause ? `${claim.coverageResult} under clause ${clause.id}` : claim.coverageResult,
    },
    { step: 4, tool: "create_claim", label: "Opened your claim", detail: `Claim ${claim.id}` },
    { step: 5, tool: "route_claim", label: "Chose the next step", detail: claim.route.replaceAll("_", " ") },
    { step: 6, tool: "rules_engine", label: "Double-checked the decision", detail: explainRoute(claim.route, claim.routeReasons) },
  ];
}

function seedFrom(id: string, sessionId: string, facts: LossFacts, createdAt: string): Claim | null {
  const policy = getPolicy(facts.policyNumber);
  if (!policy) return null;
  const coverage = checkCoverage(facts, policy);
  const route = decideRoute(facts, coverage);
  const claim = buildClaim(id, sessionId, facts, policy.namedInsured, coverage, route, [], createdAt, true);
  claim.transcript = [
    { role: "user", content: facts.narrative },
    { role: "assistant", content: `I opened ${id}. A person will read the file. This is not an approval or a denial.` },
  ];
  claim.trace = seedTrace(claim);
  return claim;
}

function seedClaims(): Claim[] {
  const hail = getPolicy("HO-100241");
  const flood = getPolicy("HO-100242");
  const claims: Claim[] = [];
  if (hail) {
    const claim = seedFrom(
      "CLM-1000",
      "seed",
      {
        policyNumber: hail.policyNumber,
        lossDate: "2026-11-02",
        address: hail.premisesAddress,
        narrative: "Seed file: hail opened shingles on November 2, 2026. No injuries.",
        peril: "wind_hail",
        damageDescription: "Holes in roof shingles.",
        injuries: false,
        injuryDescription: null,
        policeReport: null,
        suspectedIssues: false,
        asksAboutPayment: false,
      },
      "2026-11-02T15:04:00.000Z",
    );
    if (claim) claims.push(claim);
  }
  if (flood) {
    const claim = seedFrom(
      "CLM-1001",
      "seed-flood",
      {
        policyNumber: flood.policyNumber,
        lossDate: "2026-11-20",
        address: flood.premisesAddress,
        narrative: "On November 20, 2026 flood water from the bay rose into the first floor. Floors and drywall are soaked. No injuries.",
        peril: "flood",
        damageDescription: "Soaked floors and drywall.",
        injuries: false,
        injuryDescription: null,
        policeReport: null,
        suspectedIssues: false,
        asksAboutPayment: false,
      },
      "2026-12-03T18:12:00.000Z",
    );
    if (claim) claims.push(claim);
  }
  if (hail) {
    const claim = seedFrom(
      "CLM-1002",
      "seed-injury",
      {
        policyNumber: hail.policyNumber,
        lossDate: "2026-12-01",
        address: hail.premisesAddress,
        narrative: "On December 1, 2026 a supply pipe burst suddenly and flooded the kitchen. My partner slipped and broke their wrist.",
        peril: "sudden_pipe_burst",
        damageDescription: "Kitchen floor flooded.",
        injuries: true,
        injuryDescription: "Broken wrist.",
        policeReport: null,
        suspectedIssues: false,
        asksAboutPayment: false,
      },
      "2026-12-04T00:10:00.000Z",
    );
    if (claim) claims.push(claim);
  }
  return claims;
}

function ensureSeeds(file: FileShape): boolean {
  let changed = false;
  for (const seed of seedClaims()) {
    if (!file.claims.some((claim) => claim.id === seed.id)) {
      file.claims.push(seed);
      changed = true;
    }
  }
  const before = file.seq;
  withSeq(file);
  return changed || file.seq !== before;
}

function fromPersisted(raw: PersistedClaims | null): FileShape {
  const claims = (raw?.claims ?? []).map(normalizeClaim).filter((claim): claim is Claim => claim !== null);
  return withSeq({ claims, seq: raw?.seq ?? 1000 });
}

/** Reads never write. A 3s desk poll must not take the etag from a claim save. */
async function load(options?: { fresh?: boolean }): Promise<FileShape> {
  const loaded = await readPersisted(options?.fresh ? { fresh: true } : undefined);
  const file = fromPersisted(loaded.file);
  ensureSeeds(file);
  return file;
}

function sortedClaims(file: FileShape): Claim[] {
  return [...file.claims].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

async function commit(file: FileShape, etag: string | null, degraded: boolean): Promise<void> {
  await writePersisted(file, etag, degraded);
}

export function buildClaim(
  id: string,
  sessionId: string,
  facts: LossFacts,
  insuredName: string,
  coverage: CoverageDecision,
  route: RouteDecision,
  attachments: Attachment[],
  createdAt: string,
  seed = false,
): Claim {
  const flags = [...coverage.flags];
  if (facts.injuries) flags.push("injury_reported");
  if (facts.suspectedIssues) flags.push("suspected_issue");
  return {
    id,
    sessionId,
    policyNumber: facts.policyNumber,
    insuredName,
    lossDate: facts.lossDate ?? "",
    address: facts.address ?? "",
    narrative: facts.narrative,
    peril: facts.peril,
    damageDescription: facts.damageDescription ?? "",
    injuries: facts.injuries === true,
    coverageResult: coverage.result,
    citedClauses: coverage.clauses,
    flags,
    documentsRequested: coverage.documentsRequested,
    deductibleEstimate: coverage.deductibleEstimate,
    deductibleNote: coverage.deductibleNote,
    route: route.route,
    routeReasons: route.reasons,
    rationale: coverage.rationale,
    attachments,
    createdAt,
    status: "submitted",
    audit: [],
    updates: [],
    transcript: [],
    trace: [],
    decision: null,
    seed,
  };
}

function stepsToTrace(steps: ToolStep[]): ClaimTraceStep[] {
  return steps.map((step, index) => {
    const view = outcomeForStep(step, steps);
    return {
      step: step.step || index + 1,
      tool: step.tool,
      label: view.label,
      detail: clip(view.detail, 500),
    };
  });
}

export async function listClaims(): Promise<Claim[]> {
  return enqueue(async () => {
    try {
      return sortedClaims(await load({ fresh: true }));
    } catch (error) {
      if (!(error instanceof ClaimConflict)) throw error;
      try {
        return sortedClaims(await load());
      } catch (again) {
        if (!(again instanceof ClaimConflict)) throw again;
        const file = fromPersisted(null);
        ensureSeeds(file);
        return sortedClaims(file);
      }
    }
  });
}

export async function getClaim(id: string): Promise<Claim | null> {
  const claims = await listClaims();
  return claims.find((claim) => claim.id === id) ?? null;
}

export async function claimsForSession(sessionId: string, policyNumber: string): Promise<Claim[]> {
  const claims = await listClaims();
  return claims.filter((claim) => claim.sessionId === sessionId && claim.policyNumber === policyNumber && !claim.seed);
}

export async function saveClaim(
  sessionId: string,
  facts: LossFacts,
  coverage: CoverageDecision,
  route: RouteDecision,
  attachments: Attachment[],
  context?: IntakeContext,
): Promise<Claim> {
  return mutateStore((file) => {
    const policy = getPolicy(facts.policyNumber);
    const existing = file.claims.find(
      (claim) => claim.sessionId === sessionId && claim.lossDate === facts.lossDate && claim.peril === facts.peril && !claim.seed,
    );
    if (existing) {
      const rebuilt = buildClaim(
        existing.id,
        sessionId,
        facts,
        policy?.namedInsured ?? existing.insuredName,
        coverage,
        route,
        attachments.length ? attachments : existing.attachments,
        existing.createdAt,
      );
      const documents = [...rebuilt.documentsRequested];
      for (const doc of existing.documentsRequested) {
        if (!documents.includes(doc)) documents.push(doc);
      }
      const flags = [...rebuilt.flags];
      if (existing.flags.includes("adjuster_escalated") && !flags.includes("adjuster_escalated")) flags.push("adjuster_escalated");
      const reasons = [...rebuilt.routeReasons];
      const escalated = existing.audit.some((event) => event.action === "escalate") || existing.routeReasons.includes("adjuster_escalated");
      if (escalated && !reasons.includes("adjuster_escalated")) reasons.push("adjuster_escalated");
      Object.assign(existing, rebuilt, {
        documentsRequested: documents,
        flags,
        route: escalated ? "human_escalation" : rebuilt.route,
        routeReasons: reasons,
        status: existing.status,
        audit: existing.audit,
        updates: existing.updates,
        decision: existing.decision,
        transcript: chooseTranscript(existing.transcript, context?.transcript, facts.narrative),
        trace: existing.trace,
        seed: false,
      });
      return { value: existing, persist: true };
    }
    file.seq += 1;
    const claim = buildClaim(
      `CLM-${file.seq}`,
      sessionId,
      facts,
      policy?.namedInsured ?? "Policyholder",
      coverage,
      route,
      attachments,
      new Date().toISOString(),
    );
    claim.transcript = chooseTranscript([], context?.transcript, facts.narrative);
    file.claims.push(claim);
    return { value: claim, persist: true };
  });
}

export async function rememberIntake(
  id: string,
  patch: { steps?: ToolStep[]; transcript?: ChatMessage[] },
): Promise<Claim | null> {
  return mutateStore((file) => {
    const claim = file.claims.find((item) => item.id === id);
    if (!claim) return { value: null, persist: false };
    if (patch.transcript) claim.transcript = chooseTranscript(claim.transcript, patch.transcript, claim.narrative);
    if (patch.steps?.length) {
      const incoming = stepsToTrace(patch.steps);
      if (incoming.length >= claim.trace.length) claim.trace = incoming;
    }
    return { value: claim, persist: true };
  });
}

export async function attachUpdateReceipt(claimId: string, updateId: string, trace: TraceReceipt): Promise<void> {
  const clean = sanitizeTraceReceipt(trace);
  if (!clean) return;
  await mutateStore((file) => {
    const update = file.claims.find((item) => item.id === claimId)?.updates.find((item) => item.id === updateId);
    if (!update) return { value: undefined, persist: false };
    update.trace = clean;
    return { value: undefined, persist: true };
  });
}

export async function commitDecision(id: string, actor: DecisionActor, input: DecisionInput): Promise<DecisionResult> {
  try {
    return await mutateStore<DecisionResult>((file) => {
      const claim = file.claims.find((item) => item.id === id);
      if (!claim) return { value: { ok: false, error: "That claim is not on the desk." }, persist: false };
      const result = applyAdjusterDecision(claim, actor, input);
      if (!result.ok) return { value: result, persist: false };
      const index = file.claims.findIndex((item) => item.id === id);
      file.claims[index] = result.claim;
      return { value: result, persist: true };
    });
  } catch (error) {
    if (error instanceof ClaimConflict) return { ok: false, error: "The desk could not save that decision. Try again." };
    throw error;
  }
}

export async function deleteClaims(ids: string[]): Promise<void> {
  if (!ids.length) return;
  return mutateStore((file) => {
    const before = file.claims.length;
    file.claims = file.claims.filter((claim) => !ids.includes(claim.id));
    return { value: undefined, persist: file.claims.length !== before };
  });
}

export { claimStoreMode };
