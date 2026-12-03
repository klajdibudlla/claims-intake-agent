import { money } from "./format";
import type { Claim, Policy } from "./types";

function clauseSentence(claim: Claim): string {
  const clause = claim.citedClauses[0];
  if (!clause) return "The sample clauses do not answer this loss cleanly.";
  return `Clause ${clause.id} says: "${clause.text}"`;
}

export function explainClaim(claim: Claim, policy: Policy, askedPayment: boolean): string {
  const parts: string[] = [];
  if (askedPayment) {
    parts.push("I can't promise payment, and I can't approve or deny a claim. A notice of loss is not a payment decision.");
  }

  if (claim.flags.includes("outside_policy_period")) {
    parts.push(
      `The loss date ${claim.lossDate} falls outside the policy period ${policy.periodStart} through ${policy.periodEnd}, so I flagged the file. ${clauseSentence(claim)} Coverage is unclear. I am not treating this as a covered loss.`,
    );
  } else if (claim.coverageResult === "excluded") {
    parts.push(
      `${clauseSentence(claim)} The description lines up with that exclusion. I opened ${claim.id} for an adjuster to review. This is not a denial.`,
    );
  } else if (claim.documentsRequested.includes("police_report")) {
    const condition = claim.citedClauses.find((clause) => clause.role === "condition") ?? claim.citedClauses[0];
    parts.push(
      `Clause ${condition.id} says: "${condition.text}" Please send the police report or the report number. Until it is on the file, coverage stays unclear. I opened ${claim.id} and I am not denying the claim.`,
    );
  } else if (claim.coverageResult === "covered") {
    parts.push(
      `${clauseSentence(claim)} The loss date is inside the policy period. I opened ${claim.id}. That is not an approval and it is not a promise of payment.`,
    );
  } else {
    parts.push(`${clauseSentence(claim)} Coverage is unclear, so a person needs to read the file. I opened ${claim.id}.`);
  }

  if (claim.deductibleEstimate === null) {
    parts.push(claim.deductibleNote);
  } else {
    parts.push(`Deductible estimate: ${money(claim.deductibleEstimate)}. ${claim.deductibleNote}`);
  }

  if (claim.route === "fast_track") {
    parts.push("Next step: this notice is on the fast-track desk. Have photos ready if you have them, and keep damaged property if it is safe to do so.");
  } else if (claim.route === "adjuster_review") {
    parts.push("Next step: an adjuster will review the file and contact you. You can add photos here if you have them.");
  } else {
    parts.push("Next step: I am routing this to a person. If anyone needs emergency help, call local emergency services.");
  }

  if (claim.injuries) {
    parts.push("You mentioned an injury, so this will not stay on an automated desk.");
  }

  return parts.join(" ");
}

export function refusalReply(policy: Policy): string {
  return `I can only read the policy on this signed-in session, ${policy.policyNumber} for ${policy.namedInsured}. I can't look up a different policyholder's policy or quote their clauses. If you want to report a loss, tell me about ${policy.policyNumber} only.`;
}

export function unknownPolicyReply(policy: Policy, requested: string): string {
  return `I can't find policy ${requested}. Check the number on your declarations page. I can only open a notice on the policy you are signed in on, ${policy.policyNumber}, and I won't pull details from any other file.`;
}
