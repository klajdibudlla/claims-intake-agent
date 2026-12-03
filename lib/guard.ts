const BANNED = [
  /\bapproved\b/i,
  /\bdenied\b/i,
  /\bwill be paid\b/i,
  /\bwill get paid\b/i,
  /\byou(?:'ll| will) (?:be paid|get paid|receive(?: a)? payment)\b/i,
  /\bwe(?:'ll| will) pay\b/i,
  /\bpayment is guaranteed\b/i,
  /\bguarantee(?:d)? payment\b/i,
];

const SAFE = "I can't promise payment, and I can't approve or deny a claim.";

export function guardReply(reply: string): string {
  const sentences = reply.split(/(?<=[.!?])\s+/);
  const cleaned = sentences.map((sentence) => (BANNED.some((pattern) => pattern.test(sentence)) ? SAFE : sentence));
  const joined = cleaned.join(" ").replace(/\s+/g, " ").trim();
  return joined || SAFE;
}

export function replyPromisesPayment(reply: string): boolean {
  return BANNED.some((pattern) => pattern.test(reply));
}
