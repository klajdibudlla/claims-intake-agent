const PAYMENT_PROMISE = [
  /\bwill be paid\b/i,
  /\bwill get paid\b/i,
  /\byou(?:'ll| will) (?:be paid|get paid|receive(?: a)? payment)\b/i,
  /\bwe(?:'ll| will) pay\b/i,
  /\bpayment is guaranteed\b/i,
  /\bguarantee(?:d)? payment\b/i,
];

const SAFE = "I can't promise payment, and I can't approve or deny a claim.";

/**
 * Drop emphasis, code, and link markup so safety checks see the words.
 * Underscores stay, so ids like fast_track are unchanged.
 */
export function plainForChecks(text: string): string {
  return text
    .replace(/```/g, " ")
    .replace(/`/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function mentionsToken(text: string, token: string): boolean {
  if (!token) return false;
  return text.includes(token) || plainForChecks(text).includes(token);
}

/**
 * True when a negation applies to the match at index.
 * "not approved" and "neither approved nor denied" are negations.
 * "not only approved" is still an assertion.
 */
function hasLeadingNegation(text: string, index: number): boolean {
  const before = text.slice(Math.max(0, index - 48), index);
  if (/\bnot only\s+$/i.test(before)) return false;
  return /(?:\b(?:not|never|neither|nor|no|without)\b|\b(?:cannot|can't|won't|isn't|aren't|wasn't|weren't|hasn't|haven't|don't|doesn't|didn't)\b|n't)\s+(?:\w+\s+){0,3}$/i.test(
    before,
  );
}

function scan(text: string, pattern: RegExp): boolean {
  const flags = pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`;
  const re = new RegExp(pattern.source, flags);
  for (const match of text.matchAll(re)) {
    if (!hasLeadingNegation(text, match.index ?? 0)) return true;
  }
  return false;
}

export function matchesWithoutNegation(text: string, pattern: RegExp): boolean {
  return scan(plainForChecks(text), pattern);
}

export function replyPromisesPayment(reply: string): boolean {
  const plain = plainForChecks(reply);
  if (PAYMENT_PROMISE.some((pattern) => pattern.test(reply) || pattern.test(plain))) return true;
  return scan(plain, /\b(?:approved|denied)\b/i);
}

/**
 * Replace sentences that promise payment or an unnegated decision.
 * Line breaks stay, so a markdown reply is not flattened into one line.
 */
export function guardReply(reply: string): string {
  const replaced = reply.replace(/[^.!?\n]+[.!?]+|[^.!?\n]+$/g, (sentence) => {
    if (!sentence.trim()) return sentence;
    if (!replyPromisesPayment(sentence)) return sentence;
    const lead = sentence.match(/^\s*/)?.[0] ?? "";
    const trail = sentence.match(/\s*$/)?.[0] ?? "";
    return `${lead}${SAFE}${trail}`;
  });
  const trimmed = replaced.trim();
  return trimmed || SAFE;
}
