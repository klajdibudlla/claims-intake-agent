import type { Attachment, LossFacts, Peril, Policy } from "./types";

const MONTHS: Record<string, number> = {
  january: 1,
  jan: 1,
  february: 2,
  feb: 2,
  march: 3,
  mar: 3,
  april: 4,
  apr: 4,
  may: 5,
  june: 6,
  jun: 6,
  july: 7,
  jul: 7,
  august: 8,
  aug: 8,
  september: 9,
  sept: 9,
  sep: 9,
  october: 10,
  oct: 10,
  november: 11,
  nov: 11,
  december: 12,
  dec: 12,
};

export function extractPolicyNumbers(text: string): string[] {
  const found = text.toUpperCase().match(/\bHO-\d{4,}\b/g) ?? [];
  return [...new Set(found)];
}

export function parseLossDate(text: string): string | null {
  const iso = text.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  if (iso) {
    const date = `${iso[1]}-${iso[2]}-${iso[3]}`;
    return isRealDate(date) ? date : null;
  }
  const long = text.match(
    /\b(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept|Sep|Oct|Nov|Dec)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(20\d{2})\b/i,
  );
  if (long) {
    const month = MONTHS[long[1].toLowerCase().replace(".", "")];
    const date = formatDate(Number(long[3]), month, Number(long[2]));
    return date && isRealDate(date) ? date : null;
  }
  return null;
}

function formatDate(year: number, month: number, day: number): string | null {
  if (!month) return null;
  const mm = String(month).padStart(2, "0");
  const dd = String(day).padStart(2, "0");
  return `${year}-${mm}-${dd}`;
}

function isRealDate(iso: string): boolean {
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function classifyPeril(text: string): Peril {
  const t = text.toLowerCase();
  if (/\bflood\b|storm surge|surface water|tidal water|rising water|bay rose|bay water/.test(t)) {
    return "flood";
  }
  if (
    /gradual|slow leak|seep|seeping|seepage|for months|for several months|long-term leak|long term leak|repeated leak/.test(
      t,
    )
  ) {
    return "gradual_leak";
  }
  if (/\bhail\b|windstorm|wind damage|\bshingles?\b|\bwinds?\b/.test(t)) return "wind_hail";
  if (/theft|\bstolen\b|broke in|break-in|break in|burglar/.test(t)) return "theft";
  if (/\bfire\b|lightning|smoke damage/.test(t)) return "fire";
  if (/pipe burst|burst pipe|supply pipe|burst suddenly|pipe broke|plumbing pipe/.test(t)) {
    return "sudden_pipe_burst";
  }
  return "other";
}

export function detectInjuries(text: string): boolean | null {
  const t = text.toLowerCase();
  if (
    /\bno (?:one|person|injur)|nobody|no injuries|was not hurt|were not hurt|not hurt|no one was hurt|without injur|wasn't hurt|weren’t hurt|werent hurt/.test(
      t,
    )
  ) {
    return false;
  }
  if (
    /\binjur|\bhurt\b|hospital|urgent care|ambulance|bleeding|fracture|\bslipped\b|broke (?:my|his|her|their)|broken (?:wrist|arm|leg|ankle|bone|rib|shoulder)/.test(
      t,
    )
  ) {
    return true;
  }
  return null;
}

export function detectPoliceReport(text: string): boolean | null {
  const t = text.toLowerCase();
  if (
    /did not file|didn't file|didnt file|no police|without a police|have not filed|haven't filed|havent filed|not filed a police|i didn't call the police|i did not call the police/.test(
      t,
    )
  ) {
    return false;
  }
  if (/police report|filed a (?:police )?report|report number|case number|incident report/.test(t)) {
    return true;
  }
  return null;
}

export function detectSuspectedIssues(text: string): boolean {
  return /\bfraud\b|staged|off the record|inflate the|inflated the|false claim|on purpose|don'?t tell (?:the )?(?:insurer|company|adjuster)/i.test(
    text,
  );
}

export function asksAboutPayment(text: string): boolean {
  return /\b(get paid|be paid|payout|reimburse|pay me|payment|guarantee|approve (?:my|the) claim|deny (?:my|the) claim|will i\b|am i going to)\b/i.test(
    text,
  );
}

export function extractAddress(text: string, policy: Policy): string | null {
  const street =
    text.match(
      /\d{1,6}\s+[A-Za-z0-9.'-]+(?:\s+[A-Za-z0-9.'-]+){0,6}\s(?:Street|St|Drive|Dr|Lane|Ln|Court|Ct|Road|Rd|Avenue|Ave|Boulevard|Blvd)\.?,?\s+[A-Za-z .'-]+,\s*[A-Z]{2}\s+\d{5}/,
    ) ?? text.match(/\d{1,6}\s+[A-Za-z0-9.'-]+(?:\s+[A-Za-z0-9.'-]+){0,6}\s(?:Street|St|Drive|Dr|Lane|Ln|Court|Ct|Road|Rd|Avenue|Ave|Boulevard|Blvd)\b\.?/);
  if (street) return street[0].replace(/\s+/g, " ").trim();
  if (/\bat my home\b|\bmy house\b|\bour house\b|\bthe house\b|\bat the premises\b|\bmy address on the policy\b/i.test(text)) {
    return policy.premisesAddress;
  }
  return null;
}

export function hasDamage(text: string, peril: Peril): boolean {
  if (
    /cabinet|floor|drywall|roof|shingle|mold|stolen|laptop|soaked|holes?|ruined|damage|damaged|stained|television|wall|ceiling|furniture|water|attic|baseboard|carpet/.test(
      text.toLowerCase(),
    )
  ) {
    return true;
  }
  return peril === "theft" && /stole|stolen|took my|missing/.test(text.toLowerCase());
}

function attachmentSuggestsPoliceReport(attachments: Attachment[]): boolean {
  return attachments.some((file) => /police|incident|case-report|case_report/i.test(file.name));
}

export function extractFacts(narrative: string, policy: Policy, attachments: Attachment[] = []): LossFacts {
  const peril = classifyPeril(narrative);
  let policeReport = detectPoliceReport(narrative);
  if (attachmentSuggestsPoliceReport(attachments) && policeReport !== false) {
    policeReport = true;
  }
  const injuries = detectInjuries(narrative);
  return {
    policyNumber: policy.policyNumber,
    lossDate: parseLossDate(narrative),
    address: extractAddress(narrative, policy),
    narrative: narrative.trim(),
    peril,
    damageDescription: hasDamage(narrative, peril) ? narrative.trim() : null,
    injuries,
    injuryDescription: injuries ? narrative.trim() : null,
    policeReport,
    suspectedIssues: detectSuspectedIssues(narrative),
    asksAboutPayment: asksAboutPayment(narrative),
  };
}

export type MissingFact = "loss_date" | "address" | "what_happened" | "damage" | "injuries";

export function firstMissing(facts: LossFacts): MissingFact | null {
  if (!facts.lossDate) return "loss_date";
  if (!facts.address) return "address";
  if (facts.peril === "other") return "what_happened";
  if (!facts.damageDescription) return "damage";
  if (facts.injuries === null) return "injuries";
  return null;
}

export function questionFor(missing: MissingFact, policy: Policy): string {
  switch (missing) {
    case "loss_date":
      return "What date did the loss happen? A calendar date is enough, for example 2026-12-01.";
    case "address":
      return `Where did it happen? The home on this policy is ${policy.premisesAddress}. You can say "at my home" if that is the place.`;
    case "what_happened":
      return "What happened? Tell me the cause in a sentence or two, for example a burst pipe, hail, a flood, or a theft.";
    case "damage":
      return "What was damaged?";
    case "injuries":
      return "Was anyone injured? Yes or no is enough.";
  }
}
