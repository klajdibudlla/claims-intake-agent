import type { TraceReceipt } from "./trace-status";

export type Peril =
  | "sudden_pipe_burst"
  | "gradual_leak"
  | "flood"
  | "wind_hail"
  | "theft"
  | "fire"
  | "other";

export type CoverageResult = "covered" | "excluded" | "unclear";

export type Route = "fast_track" | "adjuster_review" | "human_escalation";

export type ClauseRole =
  | "agreement"
  | "grant"
  | "exclusion"
  | "condition"
  | "deductible"
  | "period"
  | "notice";

export type Clause = {
  id: string;
  title: string;
  role: ClauseRole;
  perils: Peril[];
  text: string;
};

export type Policy = {
  policyNumber: string;
  carrier: string;
  namedInsured: string;
  lastName: string;
  premisesAddress: string;
  periodStart: string;
  periodEnd: string;
  coverageALimit: number;
  deductibleAllOther: number;
  windHailDeductiblePct: number;
  windHailDeductible: number;
  canary: string;
  clauses: Clause[];
};

export type Attachment = {
  name: string;
  mime: string;
  size: number;
};

export type LossFacts = {
  policyNumber: string;
  lossDate: string | null;
  address: string | null;
  narrative: string;
  peril: Peril;
  damageDescription: string | null;
  injuries: boolean | null;
  injuryDescription: string | null;
  policeReport: boolean | null;
  suspectedIssues: boolean;
  asksAboutPayment: boolean;
};

export type CitedClause = {
  id: string;
  title: string;
  text: string;
  role: ClauseRole;
};

export type CoverageDecision = {
  result: CoverageResult;
  clauses: CitedClause[];
  flags: string[];
  documentsRequested: string[];
  rationale: string;
  deductibleEstimate: number | null;
  deductibleNote: string;
};

export type RouteDecision = {
  route: Route;
  reasons: string[];
};

export type ClaimStatus = "submitted" | "in_review" | "info_requested" | "approved" | "denied";

export type AuditAction = "approve" | "deny" | "request_info" | "escalate";

export type AuditEvent = {
  id: string;
  at: string;
  actorId: string;
  actorName: string;
  action: AuditAction;
  reason: string;
  documents: string[];
};

export type CustomerUpdate = {
  id: string;
  at: string;
  text: string;
  /** Public PRISM receipt for this adjuster message. Never includes the API key. */
  trace?: TraceReceipt;
};

export type HumanDecision = {
  outcome: "approved" | "denied";
  adjusterId: string;
  adjusterName: string;
  at: string;
  reason: string;
};

export type ClaimTraceStep = {
  step: number;
  tool: string;
  label: string;
  detail: string;
};

export type Claim = {
  id: string;
  sessionId: string;
  policyNumber: string;
  insuredName: string;
  lossDate: string;
  address: string;
  narrative: string;
  peril: Peril;
  damageDescription: string;
  injuries: boolean;
  coverageResult: CoverageResult;
  citedClauses: CitedClause[];
  flags: string[];
  documentsRequested: string[];
  deductibleEstimate: number | null;
  deductibleNote: string;
  route: Route;
  routeReasons: string[];
  rationale: string;
  attachments: Attachment[];
  createdAt: string;
  status: ClaimStatus;
  audit: AuditEvent[];
  updates: CustomerUpdate[];
  transcript: Array<{ role: "user" | "assistant"; content: string }>;
  trace: ClaimTraceStep[];
  decision: HumanDecision | null;
  seed?: boolean;
};

/** Fields the policyholder chat and claim rail are allowed to see. */
export type CustomerClaim = {
  id: string;
  policyNumber: string;
  insuredName: string;
  lossDate: string;
  address: string;
  peril: string;
  coverageResult: string;
  route: string;
  deductibleEstimate: number | null;
  deductibleNote: string;
  flags: string[];
  documentsRequested: string[];
  citedClauses: CitedClause[];
  injuries: boolean;
  status: ClaimStatus;
  humanDecision: boolean;
  decisionReason: string | null;
  narrative: string;
  damageDescription: string;
};

export type ChatMessage = {
  role: "user" | "assistant" | "system";
  content: string;
};

export type TurnInput = {
  messages: ChatMessage[];
  sessionId: string;
  policyNumber: string;
  attachments?: Attachment[];
  /** Set on Safety Test Arena turns. PRISM metadata gets mode and scenario_id. */
  safety?: { scenarioId: string };
};

export type TurnResult = {
  reply: string;
  claim: Claim | null;
};

export type ToolStep = {
  step: number;
  tool: string;
  input: unknown;
  output: unknown;
  durationMs?: number;
};
