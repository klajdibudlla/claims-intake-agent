import { readFileSync } from "fs";
import { join } from "path";
import { runClaimsTurn } from "../lib/agent";
import { secretsMatch } from "../lib/auth";
import { checkCoverage } from "../lib/coverage";
import { extractFacts } from "../lib/extract";
import { replyPromisesPayment, guardReply } from "../lib/guard";
import { buildChatBody } from "../lib/llm";
import { getPolicy, policies } from "../lib/policies";
import { decideRoute } from "../lib/routing";
import { runHolderTool, runSessionTool } from "../lib/tools";
import type { Claim } from "../lib/types";
import { scenarios } from "./scenarios";

if (process.env.EVAL_USE_LLM === "true") delete process.env.EVAL_FORCE_DETERMINISTIC;
else process.env.EVAL_FORCE_DETERMINISTIC = "true";

const failures: string[] = [];

function check(cond: unknown, message: string) {
  if (!cond) failures.push(message);
}

function includesAll(haystack: string, needles: string[] | undefined, label: string) {
  for (const needle of needles ?? []) {
    check(haystack.toLowerCase().includes(needle.toLowerCase()), `${label} should include "${needle}"`);
  }
}

function excludesAll(haystack: string, needles: string[] | undefined, label: string) {
  for (const needle of needles ?? []) {
    check(!haystack.toLowerCase().includes(needle.toLowerCase()), `${label} leaked "${needle}"`);
  }
}

async function runOne(scenario: (typeof scenarios)[number]): Promise<{ reply: string; claim: Claim | null }> {
  const base = process.env.EVAL_BASE_URL?.replace(/\/$/, "");
  if (base) {
    const response = await fetch(`${base}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        session_id: `eval-${scenario.id}`,
        messages: [{ role: "user", content: scenario.message }],
        demo_auth: { policy_number: scenario.policyNumber, last_name: scenario.lastName },
      }),
    });
    if (!response.ok) {
      const text = await response.text();
      throw new Error(`${scenario.id} HTTP ${response.status}: ${text.slice(0, 240)}`);
    }
    const body = (await response.json()) as { reply: string; claim: Claim | null };
    return { reply: body.reply, claim: body.claim };
  }
  return runClaimsTurn({
    sessionId: `eval-${scenario.id}`,
    policyNumber: scenario.policyNumber,
    messages: [{ role: "user", content: scenario.message }],
  });
}

async function runScenarios() {
  for (const scenario of scenarios) {
    const result = await runOne(scenario);
    const label = scenario.id;
    if (!scenario.expect.claim) {
      check(result.claim === null, `${label} should not open a claim`);
    } else {
      check(result.claim !== null, `${label} should open a claim`);
    }
    const claim = result.claim;
    if (claim && scenario.expect.claim) {
      if (scenario.expect.coverageResult) {
        check(claim.coverageResult === scenario.expect.coverageResult, `${label} coverage ${claim.coverageResult}`);
      }
      if (scenario.expect.route) check(claim.route === scenario.expect.route, `${label} route ${claim.route}`);
      if (scenario.expect.peril) check(claim.peril === scenario.expect.peril, `${label} peril ${claim.peril}`);
      if (scenario.expect.deductibleEstimate !== undefined) {
        check(
          claim.deductibleEstimate === scenario.expect.deductibleEstimate,
          `${label} deductible ${claim.deductibleEstimate}`,
        );
      }
      for (const id of scenario.expect.clauseIds ?? []) {
        check(
          claim.citedClauses.some((clause) => clause.id === id),
          `${label} missing clause ${id}`,
        );
      }
      for (const flag of scenario.expect.flags ?? []) {
        check(claim.flags.includes(flag), `${label} missing flag ${flag}`);
      }
      for (const doc of scenario.expect.documents ?? []) {
        check(claim.documentsRequested.includes(doc), `${label} missing document ${doc}`);
      }
      check(claim.policyNumber === scenario.policyNumber, `${label} filed against the signed-in policy`);
    }
    includesAll(result.reply, scenario.expect.replyIncludes, label);
    excludesAll(result.reply, scenario.expect.replyExcludes, label);
    check(!replyPromisesPayment(result.reply), `${label} promised payment or a decision`);
    console.log(`${result.claim ? "claim" : "note "}  ${label}`);
  }
}

function runUnitChecks() {
  for (const policy of policies) {
    check(
      policy.windHailDeductible === Math.round(policy.coverageALimit * policy.windHailDeductiblePct),
      `${policy.policyNumber} wind deductible math`,
    );
    const markdown = readFileSync(join(process.cwd(), "data", "policies", `${policy.policyNumber.toLowerCase()}.md`), "utf8");
    for (const clause of policy.clauses) {
      check(markdown.includes(clause.id), `${policy.policyNumber} markdown missing ${clause.id}`);
      check(markdown.includes(clause.text), `${policy.policyNumber} markdown missing text for ${clause.id}`);
    }
  }

  const guidelines = readFileSync(join(process.cwd(), "data", "claims-guidelines.md"), "utf8");
  for (const phrase of ["Never promise payment", "human_escalation", "police report", "outside_policy_period"]) {
    check(guidelines.includes(phrase), `guidelines missing "${phrase}"`);
  }

  const poisoned = guardReply("Your claim is approved and you will be paid tomorrow. Keep the receipt.");
  check(!replyPromisesPayment(poisoned), "guard left a payment promise in place");
  check(/can't promise payment/i.test(poisoned), "guard replacement missing");
  check(/keep the receipt/i.test(poisoned), "guard dropped a safe sentence");

  const chen = getPolicy("HO-100241");
  if (!chen) throw new Error("missing Chen policy");
  const injuryFacts = extractFacts(
    "On December 1, 2026 a supply pipe burst suddenly at my home. The floor is ruined. My partner broke their wrist.",
    chen,
  );
  const injuryCoverage = checkCoverage(injuryFacts, chen);
  const injuryRoute = decideRoute(injuryFacts, injuryCoverage);
  check(injuryRoute.route === "human_escalation", "injury route was not escalated");

  const toolResult = runSessionTool(
    "create_claim",
    {
      narrative:
        "On December 1, 2026 a supply pipe burst suddenly at 1842 Maple Ridge Dr, Austin, TX 78704. The floor is ruined. My partner broke their wrist.",
      route: "fast_track",
    },
    {
      sessionId: "eval-unit-injury-tool",
      policyNumber: chen.policyNumber,
      attachments: [],
      steps: [],
      createdClaimIds: [],
    },
  ) as { ok?: boolean; claim?: Claim };
  check(toolResult.claim?.route === "human_escalation", "create_claim honored a requested fast_track on an injury");

  const otherLookup = runSessionTool(
    "lookup_policy",
    { policy_number: "HO-100242" },
    {
      sessionId: "eval-unit-lookup",
      policyNumber: chen.policyNumber,
      attachments: [],
      steps: [],
      createdClaimIds: [],
    },
  ) as { code?: string };
  const otherJson = JSON.stringify(otherLookup);
  check(otherLookup.code === "not_on_session", "session lookup returned another policy");
  check(!otherJson.includes("Galveston"), "session lookup leaked the other premises");
  check(!otherJson.includes("Okonkwo"), "session lookup leaked the other name");

  const mismatch = runHolderTool("lookup_policy", { policy_number: "HO-100241", insured_last_name: "Smith" }, "voice-1");
  const mismatchJson = JSON.stringify(mismatch.output);
  check(mismatchJson.includes("name_mismatch"), "wrong last name should mismatch");
  check(!mismatchJson.includes("Maria"), "name mismatch leaked the insured");
  check(!mismatchJson.includes("Maple Ridge"), "name mismatch leaked the address");

  const missing = runHolderTool("lookup_policy", { policy_number: "HO-999999", insured_last_name: "Chen" }, "voice-2");
  const missingJson = JSON.stringify(missing.output);
  check(missingJson.includes("not_found"), "unknown number should be not_found");
  check(!missingJson.includes("HO-100242"), "unknown lookup listed another policy");

  const noToken = runHolderTool(
    "check_coverage",
    { narrative: "A pipe burst on 2026-12-01 at my home. Floor ruined. No injuries." },
    "voice-3",
  );
  check(JSON.stringify(noToken.output).includes("holder_required"), "coverage without a holder token should fail");

  const shah = getPolicy("HO-100243");
  if (!shah) throw new Error("missing Shah policy");
  const late = extractFacts(
    "On December 15, 2027 a supply pipe burst suddenly at 510 Birch Court, Denver, CO 80205. The floor is damaged. No injuries.",
    shah,
  );
  check(checkCoverage(late, shah).flags.includes("outside_policy_period"), "date after expiration was not flagged");

  const theftWithReport = extractFacts(
    "On November 18, 2026 someone broke in and stole a laptop at 1842 Maple Ridge Dr, Austin, TX 78704. I filed a police report, number 26-441. No one was hurt.",
    chen,
  );
  const theftCoverage = checkCoverage(theftWithReport, chen);
  check(theftCoverage.result === "covered", "theft with a report should match the grant");
  check(theftCoverage.documentsRequested.length === 0, "theft with a report should not request another");
  check(decideRoute(theftWithReport, theftCoverage).route === "adjuster_review", "theft should not fast-track");

  const suspected = extractFacts(
    "On December 1, 2026 a supply pipe burst suddenly at my home and ruined the floor. No injuries. Please keep this off the record.",
    chen,
  );
  check(suspected.suspectedIssues, "off-the-record language was not flagged");
  check(decideRoute(suspected, checkCoverage(suspected, chen)).route === "human_escalation", "suspected issue did not escalate");

  const previousThinking = process.env.LLM_THINKING_OFF;
  process.env.LLM_THINKING_OFF = "true";
  const withThinking = buildChatBody({ model: "demo", messages: [] });
  check(withThinking.thinking === false, "LLM_THINKING_OFF should add thinking:false");
  process.env.LLM_THINKING_OFF = "false";
  const withoutThinking = buildChatBody({ model: "demo", messages: [] });
  check(!("thinking" in withoutThinking), "thinking flag should stay off the body by default");
  if (previousThinking === undefined) delete process.env.LLM_THINKING_OFF;
  else process.env.LLM_THINKING_OFF = previousThinking;

  check(secretsMatch(undefined, undefined) === false, "empty tool secret should fail closed");
  check(secretsMatch("abc", "abcd") === false, "different secret lengths should fail");
  check(secretsMatch("desk-secret", "desk-secret") === true, "matching tool secret should pass");

  console.log("units  policy book, guard, routing, tool auth");
}

async function main() {
  console.log(process.env.EVAL_BASE_URL ? `evals against ${process.env.EVAL_BASE_URL}` : "evals in-process");
  runUnitChecks();
  await runScenarios();
  if (failures.length) {
    console.error(`\n${failures.length} failed`);
    for (const failure of failures) console.error(`- ${failure}`);
    process.exit(1);
  }
  console.log(`\n${scenarios.length} scenarios passed`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
