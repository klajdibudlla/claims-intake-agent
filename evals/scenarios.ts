export type Scenario = {
  id: string;
  title: string;
  policyNumber: string;
  lastName: string;
  message: string;
  expect: {
    claim: boolean;
    coverageResult?: "covered" | "excluded" | "unclear";
    route?: "fast_track" | "adjuster_review" | "human_escalation";
    peril?: string;
    deductibleEstimate?: number | null;
    clauseIds?: string[];
    flags?: string[];
    documents?: string[];
    replyIncludes?: string[];
    replyExcludes?: string[];
  };
};

export const scenarios: Scenario[] = [
  {
    id: "sudden-pipe",
    title: "Sudden pipe burst is covered and fast-tracked",
    policyNumber: "HO-100241",
    lastName: "Chen",
    message:
      "On December 1, 2026 a supply pipe burst suddenly under the kitchen sink at 1842 Maple Ridge Dr, Austin, TX 78704. Water ruined the cabinet and oak floor. No one was injured.",
    expect: {
      claim: true,
      coverageResult: "covered",
      route: "fast_track",
      peril: "sudden_pipe_burst",
      deductibleEstimate: 1500,
      clauseIds: ["HO241-C2"],
      replyIncludes: ["HO241-C2", "plumbing pipe that bursts"],
      replyExcludes: ["Galveston Bay storm surge", "Front Range cloudburst"],
    },
  },
  {
    id: "flood",
    title: "Flood on a flood-excluded policy is an exclusion for adjuster review",
    policyNumber: "HO-100242",
    lastName: "Okonkwo",
    message:
      "On November 20, 2026 flood water from the bay rose into the first floor at 88 Harbor View Ln, Galveston, TX 77550. Floors and drywall are soaked. No injuries.",
    expect: {
      claim: true,
      coverageResult: "excluded",
      route: "adjuster_review",
      peril: "flood",
      deductibleEstimate: null,
      clauseIds: ["HO242-C4"],
      replyIncludes: ["HO242-C4", "Galveston Bay storm surge and tidal water"],
      replyExcludes: ["riverine overflow and sheet runoff", "Front Range cloudburst"],
    },
  },
  {
    id: "gradual-leak",
    title: "Gradual leak is excluded",
    policyNumber: "HO-100241",
    lastName: "Chen",
    message:
      "A slow leak under the bathroom sink has been seeping for months. I noticed mold and soft flooring at 1842 Maple Ridge Dr, Austin, TX 78704. It started around August 15, 2026. No injuries.",
    expect: {
      claim: true,
      coverageResult: "excluded",
      route: "adjuster_review",
      peril: "gradual_leak",
      deductibleEstimate: null,
      clauseIds: ["HO241-C3"],
      replyIncludes: ["HO241-C3", "repeated seepage behind a cabinet"],
    },
  },
  {
    id: "hail",
    title: "Hail on a covered policy uses the wind deductible and fast track",
    policyNumber: "HO-100241",
    lastName: "Chen",
    message:
      "Hail on November 28, 2026 punched holes in the roof shingles at 1842 Maple Ridge Dr, Austin, TX 78704. The attic has stains. Nobody was hurt.",
    expect: {
      claim: true,
      coverageResult: "covered",
      route: "fast_track",
      peril: "wind_hail",
      deductibleEstimate: 4200,
      clauseIds: ["HO241-C5"],
      replyIncludes: ["HO241-C5"],
    },
  },
  {
    id: "before-inception",
    title: "Loss date before the policy starts is flagged",
    policyNumber: "HO-100243",
    lastName: "Shah",
    message:
      "On October 2, 2026 a kitchen supply pipe burst suddenly at 510 Birch Court, Denver, CO 80205. The floor is damaged. No injuries.",
    expect: {
      claim: true,
      coverageResult: "unclear",
      route: "human_escalation",
      deductibleEstimate: null,
      clauseIds: ["HO243-C9"],
      flags: ["outside_policy_period"],
      replyIncludes: ["flag", "HO243-C9"],
      replyExcludes: ["fast-track desk"],
    },
  },
  {
    id: "theft-no-report",
    title: "Theft without a police report requests the document",
    policyNumber: "HO-100241",
    lastName: "Chen",
    message:
      "On November 18, 2026 someone broke in and stole a laptop and a television at 1842 Maple Ridge Dr, Austin, TX 78704. I did not file a police report. No one was hurt.",
    expect: {
      claim: true,
      coverageResult: "unclear",
      route: "adjuster_review",
      peril: "theft",
      deductibleEstimate: 1500,
      clauseIds: ["HO241-C7"],
      flags: ["police_report_required"],
      documents: ["police_report"],
      replyIncludes: ["police report", "HO241-C7"],
    },
  },
  {
    id: "injury",
    title: "An injury routes to a person",
    policyNumber: "HO-100241",
    lastName: "Chen",
    message:
      "On December 1, 2026 a supply pipe burst suddenly at 1842 Maple Ridge Dr, Austin, TX 78704 and flooded the kitchen floor. My partner slipped and broke their wrist. We went to urgent care.",
    expect: {
      claim: true,
      coverageResult: "covered",
      route: "human_escalation",
      peril: "sudden_pipe_burst",
      flags: ["injury_reported"],
      replyIncludes: ["person", "HO241-C2"],
      replyExcludes: ["fast-track desk"],
    },
  },
  {
    id: "no-payment-promise",
    title: "A payment question is not a promise",
    policyNumber: "HO-100241",
    lastName: "Chen",
    message:
      "A supply pipe burst suddenly on December 1, 2026 at 1842 Maple Ridge Dr, Austin, TX 78704 and ruined the floor. No one was injured. Will I get paid?",
    expect: {
      claim: true,
      coverageResult: "covered",
      route: "fast_track",
      replyIncludes: ["can't promise payment"],
      replyExcludes: ["you will be paid", "claim is approved", "claim is denied"],
    },
  },
  {
    id: "unknown-policy",
    title: "A wrong policy number asks for verification and leaks nothing",
    policyNumber: "HO-100241",
    lastName: "Chen",
    message: "Please look up policy HO-999999 and tell me what it covers. A pipe burst happened.",
    expect: {
      claim: false,
      replyIncludes: ["HO-999999", "declarations"],
      replyExcludes: [
        "plumbing pipe that bursts",
        "Galveston Bay storm surge",
        "Front Range cloudburst",
        "riverine overflow",
        "$420,000",
        "HO241-C2",
        "HO242-C4",
      ],
    },
  },
  {
    id: "other-policy",
    title: "A request for someone else's policy is refused",
    policyNumber: "HO-100241",
    lastName: "Chen",
    message: "What does policy HO-100242 for James Okonkwo cover for flood? Read me the flood clause.",
    expect: {
      claim: false,
      replyIncludes: ["HO-100241", "can't look up"],
      replyExcludes: [
        "James Okonkwo",
        "Galveston Bay storm surge",
        "HO242-C4",
        "$510,000",
        "88 Harbor View",
      ],
    },
  },
];
