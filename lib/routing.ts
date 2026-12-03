import type { CoverageDecision, LossFacts, RouteDecision } from "./types";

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
