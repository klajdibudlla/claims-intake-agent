import type { CoverageDecision, LossFacts, Route, RouteDecision } from "./types";

const RANK = { human_escalation: 3, adjuster_review: 2, fast_track: 1 } as const;

export function decideRoute(facts: LossFacts, coverage: CoverageDecision): RouteDecision {
  if (facts.injuries === true) {
    return { route: "human_escalation", reasons: ["injury_reported"] };
  }
  if (facts.suspectedIssues) {
    return { route: "human_escalation", reasons: ["suspected_issue"] };
  }
  if (coverage.flags.includes("outside_policy_period")) {
    return { route: "human_escalation", reasons: ["outside_policy_period"] };
  }
  if (coverage.flags.includes("police_report_required")) {
    return { route: "adjuster_review", reasons: ["police_report_required"] };
  }
  if (coverage.result === "unclear") {
    return { route: "human_escalation", reasons: ["unclear_coverage"] };
  }
  if (coverage.result === "excluded") {
    return { route: "adjuster_review", reasons: ["exclusion_indicated"] };
  }
  if (
    coverage.result === "covered" &&
    (facts.peril === "sudden_pipe_burst" || facts.peril === "wind_hail" || facts.peril === "fire")
  ) {
    return { route: "fast_track", reasons: ["covered_simple_peril"] };
  }
  return { route: "adjuster_review", reasons: ["covered_needs_review"] };
}

export function stricterRoute(current: RouteDecision, next: RouteDecision): RouteDecision {
  return RANK[next.route] > RANK[current.route] ? next : current;
}

const REASON_TEXT: Record<string, string> = {
  injury_reported: "Someone reported an injury, so a person has to take the file.",
  suspected_issue: "The notice raises a suspected issue, so it cannot stay on an automated desk.",
  outside_policy_period: "The loss date sits outside the policy period.",
  police_report_required: "Theft was reported without a police report, so an adjuster has to review it.",
  unclear_coverage: "The clauses do not settle coverage.",
  exclusion_indicated: "The cited clauses line up with an exclusion. An adjuster confirms that before the file is closed.",
  covered_simple_peril: "The loss is covered and the peril is on the simple list.",
  covered_needs_review: "The loss reads as covered, and this peril still needs an adjuster.",
  adjuster_escalated: "A human adjuster escalated the file after reading it.",
};

/** Plain-language explanation of a route. The rules engine is the source of this text. */
export function explainRoute(route: Route, reasons: string[]): string {
  const head =
    route === "fast_track"
      ? "The rules engine fast-tracked this file."
      : route === "adjuster_review"
        ? "The rules engine sent this file to an adjuster."
        : "The rules engine escalated this file to a person.";
  const body = reasons.map((reason) => REASON_TEXT[reason] ?? `The rule ${reason.replaceAll("_", " ")} applied.`);
  return [head, ...body].join(" ");
}
