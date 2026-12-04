import { money, perilLabel, routeLabel } from "../../lib/format";
import type { TraceView } from "../../lib/trace-status";
import type { Peril, Route } from "../../lib/types";

export type Profile = {
  policyNumber: string;
  namedInsured: string;
  premisesAddress: string;
  periodStart: string;
  periodEnd: string;
  coverageALimit: number;
  deductibleAllOther: number;
  windHailDeductible: number;
};

export type PublicClaim = {
  id: string;
  policyNumber: string;
  insuredName?: string;
  lossDate: string;
  address: string;
  peril: string;
  coverageResult: string;
  route: string;
  deductibleEstimate: number | null;
  deductibleNote: string;
  flags: string[];
  documentsRequested: string[];
  citedClauses: Array<{ id: string; title?: string; text: string }>;
  injuries?: boolean;
  status?: string;
  humanDecision?: boolean;
  decisionReason?: string | null;
};

export type ToolStatus = "running" | "done" | "refused" | "needs_info" | "error";

export type ToolTrace = {
  id?: string;
  name: string;
  label: string;
  detail: string;
  status?: ToolStatus;
  emphasis?: "good" | "warn" | "bad" | "neutral";
};

export type ChatTurn = {
  role: "user" | "assistant";
  content: string;
  attachmentName?: string;
  tools?: ToolTrace[];
  claim?: PublicClaim;
  streaming?: boolean;
  note?: string;
  stopped?: boolean;
  failed?: boolean;
  stepsSettled?: boolean;
  voiceKey?: string;
  kind?: "adjuster";
  updateId?: string;
  trace?: TraceView;
};

export type StoredSession = {
  id: string;
  policyNumber: string;
  title: string;
  updatedAt: number;
  turns: ChatTurn[];
  claim: PublicClaim | null;
};

export type ToastItem = {
  id: number;
  tone: "ok" | "err";
  title: string;
  detail?: string;
};

export const SAMPLES = [
  { policyNumber: "HO-100241", lastName: "Chen", who: "Maria Chen", where: "Austin, TX" },
  { policyNumber: "HO-100242", lastName: "Okonkwo", who: "James Okonkwo", where: "Galveston, TX" },
  { policyNumber: "HO-100243", lastName: "Shah", who: "Priya Shah", where: "Denver, CO" },
] as const;

export const STARTERS = [
  {
    title: "Burst pipe",
    detail: "Sudden discharge. Kitchen cabinet and oak floor.",
    text: "On 2026-12-01 a supply pipe burst suddenly at my home. Water ruined the kitchen cabinet and the oak floor. No one was injured.",
  },
  {
    title: "Hail on the roof",
    detail: "Shingles punctured. Stains in the attic.",
    text: "Hail on 2026-11-28 punched holes in the roof shingles at my home. The attic has stains. Nobody was hurt.",
  },
  {
    title: "Slow leak",
    detail: "Months of seepage, mold, and soft flooring.",
    text: "A slow leak has been seeping for months under the sink at my home. I noticed mold and soft flooring. It started around August 15, 2026. No injuries.",
  },
] as const;

const PERILS: readonly Peril[] = ["sudden_pipe_burst", "gradual_leak", "flood", "wind_hail", "theft", "fire", "other"];
const ROUTES: readonly Route[] = ["fast_track", "adjuster_review", "human_escalation"];

export type StepState = "done" | "current" | "todo";

export type IntakeStep = {
  key: string;
  label: string;
  state: StepState;
};

export function asPeril(value: string): Peril {
  return PERILS.find((item) => item === value) ?? "other";
}

export function asRoute(value: string): Route | null {
  return ROUTES.find((item) => item === value) ?? null;
}

export function humanizeToken(value: string): string {
  const text = value.replace(/_/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name;
}

export function sessionTitle(turns: ChatTurn[]): string {
  const first = turns.find((turn) => turn.role === "user");
  if (!first) return "New notice";
  const known = STARTERS.find((starter) => starter.text === first.content);
  if (known) return known.title;
  const clean = first.content.replace(/\s+/g, " ").trim();
  return clean.length > 42 ? `${clean.slice(0, 42)}…` : clean;
}

export function relativeTime(updatedAt: number, now = Date.now()): string {
  const minutes = Math.max(0, Math.round((now - updatedAt) / 60000));
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.round(hours / 24)}d`;
}

export function intakeSteps(hasUser: boolean, pending: boolean, hasClaim: boolean): IntakeStep[] {
  if (hasClaim) {
    return [
      { key: "policy", label: "Policy", state: "done" },
      { key: "facts", label: "Facts", state: "done" },
      { key: "coverage", label: "Coverage", state: "done" },
      { key: "filed", label: "Filed", state: "done" },
    ];
  }
  if (pending && hasUser) {
    return [
      { key: "policy", label: "Policy", state: "done" },
      { key: "facts", label: "Facts", state: "done" },
      { key: "coverage", label: "Coverage", state: "current" },
      { key: "filed", label: "Filed", state: "todo" },
    ];
  }
  return [
    { key: "policy", label: "Policy", state: "done" },
    { key: "facts", label: "Facts", state: "current" },
    { key: "coverage", label: "Coverage", state: "todo" },
    { key: "filed", label: "Filed", state: "todo" },
  ];
}

export function verdictLine(result: string): string {
  if (result === "covered") return "Reads as covered";
  if (result === "excluded") return "Lines up with an exclusion";
  if (result === "unclear") return "Coverage is unclear";
  return "Coverage needs a person";
}

export function nextStepCopy(claim: PublicClaim): string {
  if (claim.status === "approved") {
    return "A human adjuster approved this file. That is their decision. It is not a promise of when any payment will arrive.";
  }
  if (claim.status === "denied") {
    const reason = claim.decisionReason ? ` Reason: ${claim.decisionReason}` : "";
    return `A human adjuster denied this file.${reason} The intake agent did not make that decision.`;
  }
  if (claim.status === "info_requested") {
    return "An adjuster asked for more information. Send the documents they listed when you have them.";
  }
  if (claim.status === "in_review") {
    return "A human adjuster is reviewing this file.";
  }
  const route = asRoute(claim.route);
  let sentence =
    "A person will read the next step on this notice. If anyone needs emergency help, call local emergency services.";
  if (route === "fast_track") {
    sentence =
      "This notice is on the fast-track desk. Have photos ready if you have them, and keep damaged property if it is safe to do so.";
  } else if (route === "adjuster_review") {
    sentence = "An adjuster will review the file and contact you. You can add photos here if you have them.";
  } else if (route === "human_escalation") {
    sentence =
      "I am routing this to a person. If anyone needs emergency help, call local emergency services.";
  }
  if (claim.injuries) {
    sentence = `${sentence} An injury was mentioned, so this will not stay on an automated desk.`;
  }
  return sentence;
}

export function toolsFromClaim(claim: PublicClaim, insured: string): ToolTrace[] {
  const route = asRoute(claim.route);
  const clause = claim.citedClauses[0];
  const routeDetail =
    route === "fast_track"
      ? "Fast track: quick review"
      : route === "adjuster_review"
        ? "Adjuster review: someone will look"
        : route === "human_escalation"
          ? "Talking to a specialist"
          : humanizeToken(claim.route);
  return [
    {
      id: "lookup_policy",
      name: "lookup_policy",
      label: "Found your policy",
      detail: `${insured} · ${claim.policyNumber}`,
      status: "done",
      emphasis: "good",
    },
    {
      id: "extract_loss_facts",
      name: "extract_loss_facts",
      label: "Understood what happened",
      detail: `${perilLabel(asPeril(claim.peril))} · ${claim.lossDate}`,
      status: "done",
      emphasis: "good",
    },
    {
      id: "check_coverage",
      name: "check_coverage",
      label: "Checked your coverage",
      detail: clause ? `${humanizeToken(claim.coverageResult)} under clause ${clause.id}` : humanizeToken(claim.coverageResult),
      status: "done",
      emphasis: "good",
    },
    {
      id: "create_claim",
      name: "create_claim",
      label: "Opened your claim",
      detail: `Claim ${claim.id}`,
      status: "done",
      emphasis: "good",
    },
    {
      id: "route_claim",
      name: "route_claim",
      label: "Chose the next step",
      detail: routeDetail,
      status: "done",
      emphasis: "good",
    },
  ];
}

export function dollars(amount: number | null | undefined): string {
  if (amount === null || amount === undefined) return "No estimate";
  return money(amount);
}

export function fileSize(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Math.max(1, Math.round(size / 1024))} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}
