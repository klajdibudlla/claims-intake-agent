import type { ClaimStatus, Route } from "./types";

export const DOCUMENT_OPTIONS = [
  { id: "photos", label: "Photos of the damage" },
  { id: "repair_estimate", label: "Repair estimate" },
  { id: "police_report", label: "Police report" },
  { id: "inventory", label: "Item inventory" },
  { id: "contractor_invoice", label: "Contractor invoice" },
] as const;

const DOCUMENT_LABELS = new Map(DOCUMENT_OPTIONS.map((item) => [item.id, item.label]));

export function documentLabel(id: string): string {
  return DOCUMENT_LABELS.get(id as (typeof DOCUMENT_OPTIONS)[number]["id"]) ?? id.replaceAll("_", " ");
}

export function statusLabel(status: string | undefined): string {
  switch (status) {
    case "submitted":
      return "Submitted";
    case "in_review":
      return "In review";
    case "info_requested":
      return "Info requested";
    case "approved":
      return "Approved";
    case "denied":
      return "Denied";
    default:
      return status ? status.replaceAll("_", " ") : "Submitted";
  }
}

export type Priority = "high" | "normal" | "low";

export function claimPriority(claim: { route: Route; injuries?: boolean; flags?: string[] }): Priority {
  const flags = claim.flags ?? [];
  if (
    claim.route === "human_escalation" ||
    claim.injuries ||
    flags.includes("injury_reported") ||
    flags.includes("suspected_issue") ||
    flags.includes("adjuster_escalated")
  ) {
    return "high";
  }
  if (claim.route === "adjuster_review") return "normal";
  return "low";
}

export function priorityLabel(priority: Priority): string {
  if (priority === "high") return "High";
  if (priority === "normal") return "Normal";
  return "Low";
}

export function claimAge(createdAt: string, now = Date.now()): string {
  const then = Date.parse(createdAt);
  if (!Number.isFinite(then)) return "Unknown age";
  const minutes = Math.max(0, Math.round((now - then) / 60000));
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} hr`;
  const days = Math.round(hours / 24);
  return days === 1 ? "1 day" : `${days} days`;
}

export function inAdjusterQueue(claim: { route: Route; status?: ClaimStatus | string }): boolean {
  if (claim.status === "approved" || claim.status === "denied") return false;
  return claim.route === "adjuster_review" || claim.route === "human_escalation";
}
