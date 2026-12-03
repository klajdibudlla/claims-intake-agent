import { mkdirSync, readFileSync, writeFileSync } from "fs";
import { checkCoverage } from "./coverage";
import { decideRoute } from "./routing";
import { getPolicy } from "./policies";
import type { Attachment, Claim, CoverageDecision, LossFacts, RouteDecision } from "./types";

type Store = { claims: Claim[]; seq: number };

const FILE = "/tmp/fnol-claims.json";

function seedClaim(): Claim {
  const policy = getPolicy("HO-100241");
  if (!policy) throw new Error("Seed policy HO-100241 is missing.");
  const facts: LossFacts = {
    policyNumber: policy.policyNumber,
    lossDate: "2026-11-02",
    address: policy.premisesAddress,
    narrative: "Seed file: hail opened shingles on November 2, 2026. No injuries.",
    peril: "wind_hail",
    damageDescription: "Holes in roof shingles.",
    injuries: false,
    injuryDescription: null,
    policeReport: null,
    suspectedIssues: false,
    asksAboutPayment: false,
  };
  const coverage = checkCoverage(facts, policy);
  const route = decideRoute(facts, coverage);
  return buildClaim("CLM-1000", "seed", facts, policy.namedInsured, coverage, route, [], "2026-11-02T15:04:00.000Z", true);
}

function load(): Store {
  try {
    const parsed = JSON.parse(readFileSync(FILE, "utf8")) as Store;
    if (parsed && Array.isArray(parsed.claims) && typeof parsed.seq === "number") {
      if (!parsed.claims.some((claim) => claim.id === "CLM-1000")) {
        parsed.claims.unshift(seedClaim());
      }
      return parsed;
    }
  } catch {
    // First process on this instance. Memory starts from the seed file below.
  }
  return { claims: [seedClaim()], seq: 1000 };
}

function globalStore(): Store {
  const g = globalThis as unknown as { __fnolStore?: Store };
  if (!g.__fnolStore) g.__fnolStore = load();
  return g.__fnolStore;
}

function persist(store: Store) {
  try {
    mkdirSync("/tmp", { recursive: true });
    writeFileSync(FILE, JSON.stringify(store));
  } catch {
    // The in-memory copy on this instance is still the source for the dashboard.
  }
}

export function listClaims(): Claim[] {
  return [...globalStore().claims].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

export function buildClaim(
  id: string,
  sessionId: string,
  facts: LossFacts,
  insuredName: string,
  coverage: CoverageDecision,
  route: RouteDecision,
  attachments: Attachment[],
  createdAt: string,
  seed = false,
): Claim {
  const flags = [...coverage.flags];
  if (facts.injuries) flags.push("injury_reported");
  if (facts.suspectedIssues) flags.push("suspected_issue");
  return {
    id,
    sessionId,
    policyNumber: facts.policyNumber,
    insuredName,
    lossDate: facts.lossDate ?? "",
    address: facts.address ?? "",
    narrative: facts.narrative,
    peril: facts.peril,
    damageDescription: facts.damageDescription ?? "",
    injuries: facts.injuries === true,
    coverageResult: coverage.result,
    citedClauses: coverage.clauses,
    flags,
    documentsRequested: coverage.documentsRequested,
    deductibleEstimate: coverage.deductibleEstimate,
    deductibleNote: coverage.deductibleNote,
    route: route.route,
    routeReasons: route.reasons,
    rationale: coverage.rationale,
    attachments,
    createdAt,
    seed,
  };
}

export function saveClaim(
  sessionId: string,
  facts: LossFacts,
  coverage: CoverageDecision,
  route: RouteDecision,
  attachments: Attachment[],
): Claim {
  const policy = getPolicy(facts.policyNumber);
  const store = globalStore();
  const existing = store.claims.find(
    (claim) =>
      claim.sessionId === sessionId &&
      claim.lossDate === facts.lossDate &&
      claim.peril === facts.peril &&
      !claim.seed,
  );
  if (existing) {
    const rebuilt = buildClaim(
      existing.id,
      sessionId,
      facts,
      policy?.namedInsured ?? existing.insuredName,
      coverage,
      route,
      attachments.length ? attachments : existing.attachments,
      existing.createdAt,
    );
    Object.assign(existing, rebuilt);
    persist(store);
    return existing;
  }
  store.seq += 1;
  const claim = buildClaim(
    `CLM-${store.seq}`,
    sessionId,
    facts,
    policy?.namedInsured ?? "Policyholder",
    coverage,
    route,
    attachments,
    new Date().toISOString(),
  );
  store.claims.push(claim);
  persist(store);
  return claim;
}

export function deleteClaims(ids: string[]) {
  if (!ids.length) return;
  const store = globalStore();
  store.claims = store.claims.filter((claim) => !ids.includes(claim.id));
  persist(store);
}
