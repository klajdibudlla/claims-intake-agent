import type { Claim, CustomerClaim } from "./types";

export function toPublicClaim(claim: Claim): CustomerClaim {
  return {
    id: claim.id,
    policyNumber: claim.policyNumber,
    insuredName: claim.insuredName,
    lossDate: claim.lossDate,
    address: claim.address,
    peril: claim.peril,
    coverageResult: claim.coverageResult,
    route: claim.route,
    deductibleEstimate: claim.deductibleEstimate,
    deductibleNote: claim.deductibleNote,
    flags: claim.flags,
    documentsRequested: claim.documentsRequested,
    citedClauses: claim.citedClauses,
    injuries: claim.injuries,
    status: claim.status,
    humanDecision: claim.decision !== null,
    decisionReason: claim.decision?.reason || null,
    narrative: claim.narrative,
    damageDescription: claim.damageDescription,
  };
}
