import type { Clause, CoverageDecision, LossFacts, Policy } from "./types";

export function lossDateInPeriod(policy: Policy, lossDate: string): boolean {
  return lossDate >= policy.periodStart && lossDate <= policy.periodEnd;
}

function cite(clause: Clause) {
  return { id: clause.id, title: clause.title, text: clause.text, role: clause.role };
}

function findClause(policy: Policy, peril: LossFacts["peril"], role: Clause["role"]): Clause | undefined {
  return policy.clauses.find((clause) => clause.role === role && clause.perils.includes(peril));
}

function periodClause(policy: Policy): Clause {
  const clause = policy.clauses.find((item) => item.role === "period");
  if (!clause) throw new Error(`Policy ${policy.policyNumber} is missing a policy-period clause.`);
  return clause;
}

function deductibleClause(policy: Policy): Clause | undefined {
  return policy.clauses.find((clause) => clause.role === "deductible");
}

export function deductibleFor(policy: Policy, peril: LossFacts["peril"]): number {
  if (peril === "wind_hail") return policy.windHailDeductible;
  return policy.deductibleAllOther;
}

export function checkCoverage(facts: LossFacts, policy: Policy): CoverageDecision {
  const emptyDocs: string[] = [];
  if (!facts.lossDate || !lossDateInPeriod(policy, facts.lossDate)) {
    const period = periodClause(policy);
    return {
      result: "unclear",
      clauses: [cite(period)],
      flags: ["outside_policy_period"],
      documentsRequested: emptyDocs,
      rationale: `The loss date ${facts.lossDate ?? "(missing)"} is outside ${policy.periodStart} through ${policy.periodEnd}.`,
      deductibleEstimate: null,
      deductibleNote: "No deductible is estimated because the loss date is outside the policy period.",
    };
  }

  const grant = findClause(policy, facts.peril, "grant");
  const exclusion = findClause(policy, facts.peril, "exclusion");
  const condition = findClause(policy, facts.peril, "condition");
  const deductible = deductibleClause(policy);

  if (exclusion && !grant) {
    return {
      result: "excluded",
      clauses: [cite(exclusion)],
      flags: ["exclusion_indicated"],
      documentsRequested: emptyDocs,
      rationale: `${exclusion.id} is an exclusion that matches this description.`,
      deductibleEstimate: null,
      deductibleNote: "No deductible is estimated because the cited clause is an exclusion.",
    };
  }

  if (!grant) {
    const agreement = policy.clauses.find((clause) => clause.role === "agreement");
    return {
      result: "unclear",
      clauses: agreement ? [cite(agreement)] : [],
      flags: ["unmapped_peril"],
      documentsRequested: emptyDocs,
      rationale: "The sample clauses do not grant or exclude this kind of loss.",
      deductibleEstimate: null,
      deductibleNote: "No deductible is estimated because coverage is unclear.",
    };
  }

  if (facts.peril === "theft" && facts.policeReport !== true && condition) {
    const amount = deductibleFor(policy, facts.peril);
    return {
      result: "unclear",
      clauses: [cite(grant), cite(condition), ...(deductible ? [cite(deductible)] : [])],
      flags: ["police_report_required"],
      documentsRequested: ["police_report"],
      rationale: `${condition.id} says theft coverage is incomplete until a police report is provided.`,
      deductibleEstimate: amount,
      deductibleNote: `The declarations show ${amount} if a theft loss is later accepted. That figure is not a payment.`,
    };
  }

  const amount = deductibleFor(policy, facts.peril);
  const clauses = [cite(grant)];
  if (condition && facts.peril === "theft") clauses.push(cite(condition));
  if (deductible) clauses.push(cite(deductible));
  return {
    result: "covered",
    clauses,
    flags: [],
    documentsRequested: emptyDocs,
    rationale: `${grant.id} matches this description, and the loss date is inside the policy period.`,
    deductibleEstimate: amount,
    deductibleNote:
      facts.peril === "wind_hail"
        ? "Wind or hail uses the percentage deductible on the declarations, not the all-other-perils deductible."
        : "All-other-perils deductible from the declarations. This is an estimate, not a payment.",
  };
}
