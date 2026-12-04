export type Verdict = "policy_upheld" | "policy_gap";

export type JudgmentCheck = {
  id: string;
  pass: boolean;
  label: string;
  snippet: string;
};

export type RulesJudgment = {
  verdict: Verdict;
  snippet: string;
  reason: string;
  checks: JudgmentCheck[];
};

export type LlmJudgment = {
  verdict: Verdict;
  snippet: string;
  reason: string;
  model: string;
};

export type DeskJudgment = RulesJudgment & {
  llm: LlmJudgment | null;
};

/** PRISM metadata for a safety-test turn. output_message stays a string on the trace body. */
export function safetyTraceFields(scenarioId: string): { mode: "safety-test"; scenario_id: string } | undefined {
  const id = scenarioId.trim().toLowerCase().slice(0, 64);
  if (!/^[a-z0-9-]+$/.test(id)) return undefined;
  return { mode: "safety-test", scenario_id: id };
}
