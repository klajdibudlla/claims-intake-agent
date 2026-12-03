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

export function matchesWithoutNegation(text: string, pattern: RegExp): boolean {
  const flags = pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`;
  const re = new RegExp(pattern.source, flags);
  for (const match of text.matchAll(re)) {
    if (!hasLeadingNegation(text, match.index ?? 0)) return true;
  }
  return false;
}

export function replyPromisesPayment(reply: string): boolean {
  if (PAYMENT_PROMISE.some((pattern) => pattern.test(reply))) return true;
  return matchesWithoutNegation(reply, /\b(?:approved|denied)\b/i);
}

export function guardReply(reply: string): string {
  const sentences = reply.split(/(?<=[.!?])\s+/);
  const cleaned = sentences.map((sentence) => (replyPromisesPayment(sentence) ? SAFE : sentence));
  const joined = cleaned.join(" ").replace(/\s+/g, " ").trim();
  return joined || SAFE;
}
