import { readFileSync } from "fs";
import { join } from "path";
import { streamClaimsTurn } from "../lib/agent";
import { DEMO_ADJUSTER } from "../lib/auth";
import { ClaimConflict, setClaimFileIoForTests, type PersistedClaims } from "../lib/claim-file";
import { commitDecision, deleteClaims, listClaims, rememberIntake, saveClaim } from "../lib/claims-store";
import { checkCoverage } from "../lib/coverage";
import { extractFacts } from "../lib/extract";
import { getPolicy } from "../lib/policies";
import { decideRoute } from "../lib/routing";

/**
 * One shared blob, two regions. Each write loses the etag once, the way a
 * chat save in iad1 collides with a voice tool in cle1, then succeeds.
 * A poll must not write, and must not surface that conflict.
 */
export async function claimConflictFailures(): Promise<string[]> {
  const failures: string[] = [];
  const check = (cond: unknown, message: string) => {
    if (!cond) failures.push(message);
  };

  const voiceRoute = readFileSync(join(process.cwd(), "app/api/voice/events/route.ts"), "utf8");
  check(/export const maxDuration = 300\b/.test(voiceRoute), "voice events stay open past the 60s platform default");
  check(voiceRoute.includes("270_000") || voiceRoute.includes("270000"), "voice events close before the function limit");

  let etag = "etag-0";
  let stored: PersistedClaims | null = null;
  let writes = 0;
  let conflicts = 0;
  let clash = true;

  const snapshot = (): PersistedClaims | null => (stored ? structuredClone(stored) : null);

  setClaimFileIoForTests({
    async read() {
      return { file: snapshot(), etag, degraded: false };
    },
    async write(file, ifMatch) {
      writes += 1;
      if (clash) {
        clash = false;
        conflicts += 1;
        const remote = snapshot() ?? { claims: [], seq: 1000 };
        remote.claims.push({
          id: `RMT-${conflicts}`,
          sessionId: "remote-region",
          policyNumber: "HO-100241",
          insuredName: "Remote",
          narrative: "Wrote from the other region",
          peril: "fire",
          coverageResult: "unclear",
          route: "adjuster_review",
          status: "submitted",
          createdAt: "2026-12-04T00:00:00.000Z",
        });
        stored = remote;
        etag = `remote-${conflicts}`;
        throw new ClaimConflict();
      }
      if (stored && ifMatch !== etag) {
        conflicts += 1;
        throw new ClaimConflict();
      }
      clash = true;
      stored = structuredClone(file);
      etag = `etag-${writes}`;
      return etag;
    },
  });

  try {
    let polled = false;
    try {
      const lists = await Promise.all([listClaims(), listClaims(), listClaims()]);
      polled = lists.every((list) => list.some((claim) => claim.id === "CLM-1001") && list.some((claim) => claim.id === "CLM-1002"));
    } catch (error) {
      check(false, `claim poll threw ${error instanceof Error ? error.message : "error"}`);
    }
    check(polled, "a claim poll shows seed files without throwing");
    check(writes === 0, "a claim poll does not write the blob");

    const policy = getPolicy("HO-100241");
    if (!policy) throw new Error("missing Chen policy");
    const hail = extractFacts(
      "On November 2, 2026 hail opened shingles at 1842 Maple Ridge Dr, Austin, TX 78704. No injuries.",
      policy,
    );
    const burst = extractFacts(
      "On December 1, 2026 a supply pipe burst suddenly at 1842 Maple Ridge Dr, Austin, TX 78704. The floor is ruined. No one was hurt.",
      policy,
    );
    const hailCoverage = checkCoverage(hail, policy);
    const burstCoverage = checkCoverage(burst, policy);

    let raced = false;
    try {
      const [left, right] = await Promise.all([
        saveClaim("race-hail", hail, hailCoverage, decideRoute(hail, hailCoverage), []),
        saveClaim("race-burst", burst, burstCoverage, decideRoute(burst, burstCoverage), []),
      ]);
      const listed = await listClaims();
      check(left.id !== right.id, "concurrent saves receive distinct claim ids");
      check(listed.some((claim) => claim.id === left.id) && listed.some((claim) => claim.id === right.id), "both concurrent saves remain on the file");
      check(listed.some((claim) => claim.sessionId === "remote-region"), "a retry re-reads the other region's write");
      const noted = await rememberIntake(left.id, { transcript: [{ role: "user", content: "Hail note from the desk." }] });
      check(noted?.transcript.some((turn) => turn.content === "Hail note from the desk.") === true, "rememberIntake retries through an etag conflict");
      await deleteClaims([right.id]);
      const afterDelete = await listClaims();
      check(!afterDelete.some((claim) => claim.id === right.id), "deleteClaims retries through an etag conflict");
      check(afterDelete.some((claim) => claim.id === left.id), "deleteClaims keeps the other file");
      const decided = await commitDecision(left.id, DEMO_ADJUSTER, { action: "approve", reason: "Photos match the cited grant." });
      check(decided.ok, "commitDecision retries through an etag conflict");
      if (decided.ok) check(decided.claim.status === "approved", "the retried decision is stored");
      raced = conflicts > 0 && listed.some((claim) => claim.sessionId === "remote-region");
    } catch (error) {
      check(false, `concurrent writers threw ${error instanceof Error ? error.message : "error"}`);
    }
    check(raced, "the eval forced etag conflicts between writers");

    setClaimFileIoForTests({
      async read() {
        return { file: snapshot(), etag, degraded: false };
      },
      async write() {
        conflicts += 1;
        etag = `stuck-${conflicts}`;
        throw new ClaimConflict();
      },
    });
    const exhausted = await commitDecision("CLM-1001", DEMO_ADJUSTER, { action: "approve", reason: "This write never lands." });
    check(!exhausted.ok, "a stuck blob does not report a saved decision");
    if (!exhausted.ok) check(/try again/i.test(exhausted.error), "a stuck blob asks the adjuster to retry");
    let gaveUp = false;
    try {
      await saveClaim("race-stuck", hail, hailCoverage, decideRoute(hail, hailCoverage), []);
    } catch (error) {
      gaveUp = error instanceof ClaimConflict;
    }
    check(gaveUp, "saveClaim stops after repeated etag conflicts");
  } finally {
    setClaimFileIoForTests(null);
  }

  return failures;
}

/**
 * After a put(), the blob CDN still serves the previous body and etag.
 * The next write in this instance must use the etag from that put().
 * A conflict must re-read with a cache bypass, and a stuck store must not
 * end the chat turn.
 */
export async function staleBlobFailures(): Promise<string[]> {
  const failures: string[] = [];
  const check = (cond: unknown, message: string) => {
    if (!cond) failures.push(message);
  };

  const policy = getPolicy("HO-100241");
  if (!policy) throw new Error("missing Chen policy");
  const hail = extractFacts(
    "On November 2, 2026 hail opened shingles at 1842 Maple Ridge Dr, Austin, TX 78704. No injuries.",
    policy,
  );
  const burst = extractFacts(
    "On December 2, 2026 a supply pipe burst suddenly at 1842 Maple Ridge Dr, Austin, TX 78704. About $6000 of damage. No one was hurt.",
    policy,
  );
  const hailCoverage = checkCoverage(hail, policy);
  const burstCoverage = checkCoverage(burst, policy);

  let truthEtag = "etag-0";
  let truth: PersistedClaims = { claims: [], seq: 1000 };
  let cacheEtag = "etag-0";
  let cache: PersistedClaims = { claims: [], seq: 1000 };
  let staleReads = 0;
  let freshReads = 0;
  const clone = (file: PersistedClaims): PersistedClaims => structuredClone(file);

  setClaimFileIoForTests({
    async read(options) {
      if (options?.fresh) {
        freshReads += 1;
        return { file: clone(truth), etag: truthEtag, degraded: false };
      }
      staleReads += 1;
      return { file: clone(cache), etag: cacheEtag, degraded: false };
    },
    async write(file, ifMatch) {
      if (ifMatch !== truthEtag) throw new ClaimConflict();
      truth = clone(file);
      truthEtag = `etag-${truth.claims.length}`;
      return truthEtag;
    },
  });

  try {
    const first = await saveClaim("stale-hail", hail, hailCoverage, decideRoute(hail, hailCoverage), []);
    const second = await saveClaim("stale-burst", burst, burstCoverage, decideRoute(burst, burstCoverage), []);
    check(first.id !== second.id, "two saves after a stale cache get distinct ids");
    check(staleReads === 1, "the second save uses the etag from our own put instead of the cached read");
    check(freshReads === 0, "a same-instance save does not need a cache-busted read");
    const listed = await listClaims();
    check(listed.some((claim) => claim.id === first.id) && listed.some((claim) => claim.id === second.id), "both saves are visible on a fresh read");
    check(cacheEtag === "etag-0", "the cached blob was left stale on purpose");

    setClaimFileIoForTests({
      async read(options) {
        if (options?.fresh) {
          freshReads += 1;
          return { file: clone(truth), etag: truthEtag, degraded: false };
        }
        staleReads += 1;
        return { file: { claims: [], seq: 1000 }, etag: "etag-0", degraded: false };
      },
      async write(file, ifMatch) {
        if (ifMatch !== truthEtag) throw new ClaimConflict();
        truth = clone(file);
        truthEtag = `etag-${truth.claims.length}`;
        return truthEtag;
      },
    });
    freshReads = 0;
    const before = truth.claims.length;
    const third = await saveClaim("stale-fresh", burst, burstCoverage, decideRoute(burst, burstCoverage), []);
    check(freshReads > 0, "a conflict re-reads through the cache");
    check(truth.claims.length > before, "the cache-busted retry stores the claim");
    check(truth.claims.some((claim) => claim && typeof claim === "object" && (claim as { id?: string }).id === third.id), "the fresh read kept the new claim id");
    check(truth.claims.some((claim) => claim && typeof claim === "object" && (claim as { id?: string }).id === first.id), "the fresh read did not drop the earlier claim");

    setClaimFileIoForTests({
      async read(options) {
        if (options?.fresh) {
          freshReads += 1;
          if (freshReads < 2) return { file: { claims: [], seq: 1000 }, etag: "etag-0", degraded: false };
          return { file: clone(truth), etag: truthEtag, degraded: false };
        }
        staleReads += 1;
        return { file: { claims: [], seq: 1000 }, etag: "etag-0", degraded: false };
      },
      async write(file, ifMatch) {
        if (ifMatch !== truthEtag) throw new ClaimConflict();
        truth = clone(file);
        truthEtag = `etag-${truth.claims.length}`;
        return truthEtag;
      },
    });
    freshReads = 0;
    const beforeLate = truth.claims.length;
    const fourth = await saveClaim("stale-second-bust", burst, burstCoverage, decideRoute(burst, burstCoverage), []);
    check(freshReads >= 2, "a cache-busted read that is still stale is fetched again");
    check(truth.claims.length > beforeLate, "the later cache-busted read stores the claim");
    check(
      truth.claims.some((claim) => claim && typeof claim === "object" && (claim as { id?: string }).id === fourth.id),
      "the second fresh read kept the new claim id",
    );
    check(
      truth.claims.some((claim) => claim && typeof claim === "object" && (claim as { id?: string }).id === first.id),
      "the second fresh read did not drop the earlier claim",
    );

    setClaimFileIoForTests({
      async read() {
        return { file: { claims: [], seq: 1000 }, etag: "stuck", degraded: false };
      },
      async write() {
        throw new ClaimConflict();
      },
    });
    let reply = "";
    let errored = false;
    for await (const event of streamClaimsTurn({
      sessionId: "stale-reply",
      policyNumber: "HO-100241",
      messages: [
        {
          role: "user",
          content:
            "On December 2, 2026 a supply pipe burst suddenly at 1842 Maple Ridge Dr, Austin, TX 78704. About $6000 of damage. No one was hurt.",
        },
      ],
    })) {
      if (event.type === "error") errored = true;
      if (event.type === "done") reply = event.reply;
    }
    check(!errored, "a stuck blob does not end the chat with an error event");
    check(reply.length > 20 && !/could not finish/i.test(reply), "the desk still answers when the claim store keeps conflicting");
  } finally {
    setClaimFileIoForTests(null);
  }

  return failures;
}
