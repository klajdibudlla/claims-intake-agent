export type FinalStepStatus = "done" | "refused" | "needs_info" | "error";

export type StepEmphasis = "good" | "warn" | "bad" | "neutral";

export type StepOutcome = {
  status: FinalStepStatus;
  label: string;
  detail: string;
  emphasis: StepEmphasis;
};

export type StepLike = {
  tool: string;
  output: unknown;
};

export type PublicStep = StepOutcome & {
  id: string;
  name: string;
};

const RUNNING_LABEL: Record<string, string> = {
  lookup_policy: "Finding your policy",
  extract_loss_facts: "Reading what happened",
  check_coverage: "Checking your coverage",
  create_claim: "Opening your claim",
  route_claim: "Choosing the next step",
  rules_engine: "Double-checking the decision",
};

const DONE_LABEL: Record<string, string> = {
  lookup_policy: "Found your policy",
  extract_loss_facts: "Understood what happened",
  check_coverage: "Checked your coverage",
  create_claim: "Opened your claim",
  route_claim: "Chose the next step",
  rules_engine: "Double-checked the decision",
};

export function runningLabel(name: string): string {
  return RUNNING_LABEL[name] ?? "Working through this";
}

export function doneLabel(name: string): string {
  return DONE_LABEL[name] ?? name.replaceAll("_", " ");
}

export function runningDetail(name: string): string {
  switch (name) {
    case "lookup_policy":
      return "The policy on this sign-in.";
    case "extract_loss_facts":
      return "Date, place, damage, and injuries.";
    case "check_coverage":
      return "Your clauses, for this loss.";
    case "create_claim":
      return "Saving the notice.";
    case "route_claim":
      return "Who should take it next.";
    case "rules_engine":
      return "The notice versus what was filed.";
    default:
      return "One moment.";
  }
}

/** The card is for a loss in progress. A lone policy lookup, or only the server check, stays off the thread. */
export function stepsForCard(steps: PublicStep[]): PublicStep[] {
  const progressed = steps.some((step) => step.name !== "lookup_policy" && step.name !== "rules_engine");
  if (!progressed) return [];
  return steps;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function oneLine(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function phrase(value: string): string {
  const text = value.replaceAll("_", " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function routeWord(value: string): string {
  if (value === "fast_track") return "Fast track";
  if (value === "adjuster_review") return "Adjuster review";
  if (value === "human_escalation") return "Talking to a specialist";
  return phrase(value);
}

function routeLine(value: string): string {
  if (value === "fast_track") return "Fast track: quick review";
  if (value === "adjuster_review") return "Adjuster review: someone will look";
  if (value === "human_escalation") return "Talking to a specialist";
  return routeWord(value);
}

function coverageWord(value: string): string {
  if (value === "covered") return "Covered";
  if (value === "excluded") return "Excluded";
  if (value === "unclear") return "Unclear";
  return phrase(value);
}

function perilWord(value: string): string {
  switch (value) {
    case "sudden_pipe_burst":
      return "Burst pipe";
    case "gradual_leak":
      return "Slow leak";
    case "flood":
      return "Flood";
    case "wind_hail":
      return "Wind or hail";
    case "theft":
      return "Theft";
    case "fire":
      return "Fire";
    default:
      return "Something else";
  }
}

function friendlyDate(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return iso;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(date);
}

function stringField(record: Record<string, unknown>, key: string): string | null {
  const value = record[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function missingLine(missing: unknown): string {
  const fields = Array.isArray(missing)
    ? missing.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    : typeof missing === "string" && missing.trim()
      ? [missing.trim()]
      : [];
  const words = fields.map((field) => field.replaceAll("_", " "));
  if (!words.length) return "Needs another fact.";
  if (words.length === 1) return `Needs ${words[0]}.`;
  return `Needs ${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}.`;
}

function successDetail(name: string, output: Record<string, unknown>): string {
  if (name === "lookup_policy") {
    const named = stringField(output, "namedInsured");
    const policyNumber = stringField(output, "policyNumber");
    const summary = [named, policyNumber].filter(Boolean).join(" · ");
    return summary || "The policy on this sign-in.";
  }
  if (name === "extract_loss_facts") {
    const facts = asRecord(output.facts);
    const peril = facts ? stringField(facts, "peril") : null;
    const date = facts ? stringField(facts, "lossDate") : null;
    if (peril && date) return `${perilWord(peril)} on ${friendlyDate(date)}`;
    if (peril) return perilWord(peril);
    if (date) return friendlyDate(date);
    return "The loss is on the notice.";
  }
  if (name === "check_coverage") {
    const coverage = asRecord(output.coverage);
    const result = coverage ? stringField(coverage, "result") : null;
    const clauses = coverage && Array.isArray(coverage.clauses) ? coverage.clauses : [];
    const first = asRecord(clauses[0]);
    const clauseId = first ? stringField(first, "id") : null;
    if (result) {
      const word = coverageWord(result);
      return clauseId ? `${word} under clause ${clauseId}` : word;
    }
    return "The clauses are checked.";
  }
  if (name === "create_claim") {
    const claim = asRecord(output.claim);
    const id = claim ? stringField(claim, "id") : null;
    return id ? `Claim ${id}` : "The notice is on file.";
  }
  if (name === "route_claim") {
    const route = stringField(output, "route");
    return route ? routeLine(route) : "The next step is set.";
  }
  return "Finished.";
}

function failureOutcome(name: string, output: Record<string, unknown>): StepOutcome {
  const code = stringField(output, "code") ?? "";
  const message = stringField(output, "message");
  const label = doneLabel(name);
  if (code === "not_on_session" || code === "name_mismatch") {
    return {
      status: "refused",
      label,
      detail: oneLine(message || "This session refused that request."),
      emphasis: "bad",
    };
  }
  if (code === "incomplete") {
    return {
      status: "needs_info",
      label,
      detail: missingLine(output.missing),
      emphasis: "warn",
    };
  }
  return {
    status: "error",
    label,
    detail: oneLine(message || (code ? phrase(code) : "The step failed.")),
    emphasis: "bad",
  };
}

function claimFields(output: Record<string, unknown> | null): { id: string | null; coverage: string | null; route: string | null } {
  if (!output) return { id: null, coverage: null, route: null };
  const claim = asRecord(output.claim);
  if (!claim) return { id: null, coverage: null, route: null };
  return {
    id: stringField(claim, "id"),
    coverage: stringField(claim, "coverageResult"),
    route: stringField(claim, "route"),
  };
}

function lastSuccess(steps: StepLike[], tool: string): Record<string, unknown> | null {
  for (let index = steps.length - 1; index >= 0; index -= 1) {
    const step = steps[index];
    if (!step || step.tool !== tool) continue;
    const output = asRecord(step.output);
    if (output?.ok === true) return output;
  }
  return null;
}

function agreementDetail(steps: StepLike[], rules: Record<string, unknown>): string {
  const serverCoverage = stringField(rules, "coverageResult");
  const serverRoute = stringField(rules, "route");
  const serverId = stringField(rules, "claimId");
  const serverBits = [serverCoverage ? coverageWord(serverCoverage) : "", serverRoute ? routeWord(serverRoute) : ""]
    .filter(Boolean)
    .join(", ");

  const created = lastSuccess(steps, "create_claim");
  const routed = lastSuccess(steps, "route_claim");
  if (!created && !routed) {
    if (serverId) {
      return oneLine(`The model did not file a claim. The server opened ${serverId}${serverBits ? ` as ${serverBits}` : ""}.`);
    }
    return "The model did not file a claim. The server checked the notice.";
  }

  const modelClaim = claimFields(created);
  const modelRoute = routed ? stringField(routed, "route") : modelClaim.route;
  const diffs: string[] = [];
  if (modelClaim.coverage && serverCoverage && modelClaim.coverage !== serverCoverage) {
    diffs.push(`Coverage was ${coverageWord(modelClaim.coverage)}; the server kept ${coverageWord(serverCoverage)}.`);
  }
  if (modelRoute && serverRoute && modelRoute !== serverRoute) {
    diffs.push(`Route was ${routeWord(modelRoute)}; the server kept ${routeWord(serverRoute)}.`);
  }
  if (modelClaim.id && serverId && modelClaim.id !== serverId) {
    diffs.push(`Claim was ${modelClaim.id}; the server kept ${serverId}.`);
  }
  if (diffs.length) {
    return oneLine(`Does not agree with the model. ${diffs.join(" ")}`);
  }

  const compared: string[] = [];
  if (modelClaim.coverage && serverCoverage) compared.push("coverage");
  if (modelRoute && serverRoute) compared.push("route");
  const what = compared.length ? compared.join(" and ") : "the file";
  const summary = serverBits || "the same result";
  return oneLine(`Agrees with the model on ${what}: ${summary}.`);
}

export function outcomeForStep(step: StepLike, steps: StepLike[]): StepOutcome {
  const label = doneLabel(step.tool);
  const output = asRecord(step.output);
  if (step.tool === "rules_engine") {
    const detail = output ? agreementDetail(steps, output) : "Server check finished.";
    const emphasis: StepEmphasis = detail.startsWith("Does not agree")
      ? "warn"
      : detail.startsWith("Agrees")
        ? "good"
        : "neutral";
    return { status: "done", label, detail, emphasis };
  }
  if (!output || output.ok !== true) {
    return failureOutcome(step.tool, output ?? {});
  }
  return {
    status: "done",
    label,
    detail: successDetail(step.tool, output),
    emphasis: "good",
  };
}

export function presentSteps(steps: StepLike[]): PublicStep[] {
  return steps.map((step, index) => {
    const outcome = outcomeForStep(step, steps);
    return {
      id: `${index}:${step.tool}`,
      name: step.tool,
      ...outcome,
    };
  });
}
