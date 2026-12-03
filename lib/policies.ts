import type { Policy } from "./types";
import ho241 from "../data/policies/ho-100241.json";
import ho242 from "../data/policies/ho-100242.json";
import ho243 from "../data/policies/ho-100243.json";

export const policies: Policy[] = [ho241, ho242, ho243] as Policy[];

export function getPolicy(policyNumber: string | undefined | null): Policy | undefined {
  if (!policyNumber) return undefined;
  const key = policyNumber.trim().toUpperCase();
  return policies.find((policy) => policy.policyNumber.toUpperCase() === key);
}

export function lastNameMatches(policy: Policy, lastName: string | undefined | null): boolean {
  if (!lastName) return false;
  return policy.lastName.toLowerCase() === lastName.trim().toLowerCase();
}

export function authenticateHolder(
  policyNumber: string,
  lastName: string,
): { ok: true; policy: Policy } | { ok: false; code: "not_found" | "name_mismatch" } {
  const policy = getPolicy(policyNumber);
  if (!policy) return { ok: false, code: "not_found" };
  if (!lastNameMatches(policy, lastName)) return { ok: false, code: "name_mismatch" };
  return { ok: true, policy };
}

export function publicPolicySummary(policy: Policy) {
  return {
    policyNumber: policy.policyNumber,
    namedInsured: policy.namedInsured,
    premisesAddress: policy.premisesAddress,
    periodStart: policy.periodStart,
    periodEnd: policy.periodEnd,
    coverageALimit: policy.coverageALimit,
    deductibleAllOther: policy.deductibleAllOther,
    windHailDeductible: policy.windHailDeductible,
  };
}
