import { randomBytes } from "crypto";
import { DOCUMENT_OPTIONS, documentLabel } from "./claim-meta";
import type { AuditAction, AuditEvent, Claim, CustomerUpdate, HumanDecision } from "./types";

const ALLOWED_DOCUMENTS = new Set<string>(DOCUMENT_OPTIONS.map((item) => item.id));

export type DecisionActor = { id: string; name: string };

export type DecisionInput = {
  action: AuditAction;
  reason?: string;
  documents?: string[];
};

export type DecisionResult = { ok: true; claim: Claim } | { ok: false; error: string };

function eventId(prefix: string): string {
  return `${prefix}_${randomBytes(4).toString("hex")}`;
}

export function customerUpdateText(
  claimId: string,
  actorName: string,
  action: AuditAction,
  reason: string,
  documents: string[],
): string {
  const head = `An adjuster reviewed your claim ${claimId}:`;
  if (action === "approve") {
    const note = reason ? ` Note: ${reason}` : "";
    return `${head} ${actorName} approved the file. This decision was made by a human adjuster.${note} It is not a promise of when any payment will arrive.`;
  }
  if (action === "deny") {
    return `${head} ${actorName} denied the file. Reason: ${reason} This decision was made by a human adjuster.`;
  }
  if (action === "request_info") {
    const list = documents.map((id) => documentLabel(id)).join(", ");
    return `${head} ${actorName} needs these documents: ${list}.`;
  }
  return `${head} ${actorName} escalated the file to a specialist. Reason: ${reason}`;
}

/**
 * Apply one human adjuster action. The intake agent never calls this.
 * Approve and deny are final. A later action on a decided file is rejected.
 */
export function applyAdjusterDecision(
  claim: Claim,
  actor: DecisionActor,
  input: DecisionInput,
  now = new Date().toISOString(),
): DecisionResult {
  if (claim.status === "approved" || claim.status === "denied" || claim.decision) {
    return { ok: false, error: "A human adjuster already decided this file." };
  }
  const reason = (input.reason ?? "").replace(/\s+/g, " ").trim();
  const documents = [...new Set((input.documents ?? []).filter((id) => ALLOWED_DOCUMENTS.has(id)))];
  if (reason.length > 500) return { ok: false, error: "Keep the note under 500 characters." };
  if ((input.action === "deny" || input.action === "escalate") && reason.length < 3) {
    return { ok: false, error: input.action === "deny" ? "A denial needs a reason." : "An escalation needs a reason." };
  }
  if (input.action === "request_info" && documents.length === 0) {
    return { ok: false, error: "Pick at least one document." };
  }

  const event: AuditEvent = {
    id: eventId("aud"),
    at: now,
    actorId: actor.id,
    actorName: actor.name,
    action: input.action,
    reason,
    documents,
  };
  const update: CustomerUpdate = {
    id: eventId("upd"),
    at: now,
    text: customerUpdateText(claim.id, actor.name, input.action, reason, documents),
  };
  const next: Claim = {
    ...claim,
    flags: [...claim.flags],
    documentsRequested: [...claim.documentsRequested],
    routeReasons: [...claim.routeReasons],
    audit: [...claim.audit, event],
    updates: [...claim.updates, update],
  };

  if (input.action === "approve" || input.action === "deny") {
    const decision: HumanDecision = {
      outcome: input.action === "approve" ? "approved" : "denied",
      adjusterId: actor.id,
      adjusterName: actor.name,
      at: now,
      reason,
    };
    next.status = decision.outcome;
    next.decision = decision;
    return { ok: true, claim: next };
  }

  if (input.action === "request_info") {
    next.status = "info_requested";
    next.documentsRequested = [...new Set([...claim.documentsRequested, ...documents])];
    return { ok: true, claim: next };
  }

  next.status = "in_review";
  next.route = "human_escalation";
  if (!next.routeReasons.includes("adjuster_escalated")) next.routeReasons.push("adjuster_escalated");
  if (!next.flags.includes("adjuster_escalated")) next.flags.push("adjuster_escalated");
  return { ok: true, claim: next };
}
