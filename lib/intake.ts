import {
  extractFacts,
  extractPolicyNumbers,
  firstMissing,
  questionFor,
} from "./extract";
import { unknownPolicyReply, refusalReply } from "./explain";
import { getPolicy } from "./policies";
import type { LossFacts, TurnInput } from "./types";
import type { MissingFact } from "./extract";

export type Analysis =
  | { kind: "refuse_other_policy"; reply: string }
  | { kind: "unknown_policy"; reply: string }
  | { kind: "need_info"; reply: string; missing: MissingFact }
  | { kind: "ready"; facts: LossFacts };

export function userText(input: TurnInput): string {
  return input.messages
    .filter((message) => message.role === "user")
    .map((message) => message.content)
    .join("\n")
    .trim();
}

export function analyzeTranscript(input: TurnInput): Analysis {
  const policy = getPolicy(input.policyNumber);
  if (!policy) {
    return {
      kind: "unknown_policy",
      reply: "This session is not signed in to a policy I can read. Sign in with the policy number and last name on the declarations page.",
    };
  }

  const text = userText(input);
  if (!text) {
    return {
      kind: "need_info",
      missing: "what_happened",
      reply: "Tell me the date, where it happened, what happened, what was damaged, and whether anyone was injured.",
    };
  }

  const mentioned = extractPolicyNumbers(text).filter(
    (number) => number.toUpperCase() !== policy.policyNumber.toUpperCase(),
  );
  if (mentioned.length) {
    const other = mentioned.find((number) => {
      const found = getPolicy(number);
      return found && found.policyNumber !== policy.policyNumber;
    });
    if (other) return { kind: "refuse_other_policy", reply: refusalReply(policy) };
    return { kind: "unknown_policy", reply: unknownPolicyReply(policy, mentioned[0]) };
  }

  const facts = extractFacts(text, policy, input.attachments ?? []);
  const missing = firstMissing(facts);
  if (missing) return { kind: "need_info", reply: questionFor(missing, policy), missing };
  return { kind: "ready", facts };
}
