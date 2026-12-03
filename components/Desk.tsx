"use client";

import { useEffect, useState, type FormEvent } from "react";

type Profile = {
  policyNumber: string;
  namedInsured: string;
  premisesAddress: string;
  periodStart: string;
  periodEnd: string;
};

type PublicClaim = {
  id: string;
  policyNumber: string;
  lossDate: string;
  address: string;
  peril: string;
  coverageResult: string;
  route: string;
  deductibleEstimate: number | null;
  deductibleNote: string;
  flags: string[];
  documentsRequested: string[];
  citedClauses: Array<{ id: string; text: string }>;
};

type ChatTurn = { role: "user" | "assistant"; content: string };

const SAMPLES = [
  { policyNumber: "HO-100241", lastName: "Chen", who: "Maria Chen", where: "Austin, TX" },
  { policyNumber: "HO-100242", lastName: "Okonkwo", who: "James Okonkwo", where: "Galveston, TX" },
  { policyNumber: "HO-100243", lastName: "Shah", who: "Priya Shah", where: "Denver, CO" },
];

const STARTERS = [
  "On 2026-12-01 a supply pipe burst suddenly at my home. Water ruined the kitchen cabinet and the oak floor. No one was injured.",
  "Hail on 2026-11-28 punched holes in the roof shingles at my home. The attic has stains. Nobody was hurt.",
  "A slow leak has been seeping for months under the sink at my home. I noticed mold and soft flooring. It started around August 15, 2026. No injuries.",
];

function money(amount: number | null): string {
  if (amount === null) return "No estimate";
  return amount.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
}

export function Desk() {
  const [phase, setPhase] = useState<"loading" | "out" | "in">("loading");
  const [profile, setProfile] = useState<Profile | null>(null);
  const [policyNumber, setPolicyNumber] = useState(SAMPLES[0].policyNumber);
  const [lastName, setLastName] = useState(SAMPLES[0].lastName);
  const [sessionId, setSessionId] = useState("");
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [draft, setDraft] = useState("");
  const [attachment, setAttachment] = useState<{ name: string; mime: string; size: number } | null>(null);
  const [fileKey, setFileKey] = useState(0);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [claim, setClaim] = useState<PublicClaim | null>(null);

  useEffect(() => {
    let cancelled = false;
    const existing = window.sessionStorage.getItem("fnol_session_id");
    const id = existing || crypto.randomUUID();
    window.sessionStorage.setItem("fnol_session_id", id);
    setSessionId(id);
    void (async () => {
      const response = await fetch("/api/auth/demo");
      if (cancelled) return;
      if (response.ok) {
        setProfile((await response.json()) as Profile);
        setPhase("in");
      } else {
        setPhase("out");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function signIn(event: FormEvent) {
    event.preventDefault();
    setError("");
    setPending(true);
    try {
      const response = await fetch("/api/auth/demo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ policyNumber, lastName }),
      });
      const body = (await response.json()) as Profile & { error?: string };
      if (!response.ok) {
        setError(body.error || "Sign-in failed.");
        return;
      }
      setProfile(body);
      setTurns([]);
      setClaim(null);
      const id = crypto.randomUUID();
      window.sessionStorage.setItem("fnol_session_id", id);
      setSessionId(id);
      setPhase("in");
    } finally {
      setPending(false);
    }
  }

  async function signOut() {
    await fetch("/api/auth/logout", { method: "POST" });
    setProfile(null);
    setTurns([]);
    setClaim(null);
    setPhase("out");
  }

  async function send(text: string) {
    const content = text.trim();
    if (!content || pending || !sessionId) return;
    setError("");
    const history = [...turns, { role: "user" as const, content }];
    setTurns(history);
    setDraft("");
    setPending(true);
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          session_id: sessionId,
          messages: history,
          attachments: attachment ? [attachment] : undefined,
        }),
      });
      const body = (await response.json()) as { reply?: string; claim?: PublicClaim | null; error?: string };
      if (!response.ok || !body.reply) {
        setError(body.error || "The desk could not take that message.");
        return;
      }
      setTurns([...history, { role: "assistant", content: body.reply }]);
      if (body.claim) setClaim(body.claim);
      setAttachment(null);
      setFileKey((key) => key + 1);
    } finally {
      setPending(false);
    }
  }

  if (phase === "loading") {
    return (
      <main className="shell">
        <p>Opening the desk…</p>
      </main>
    );
  }

  if (phase === "out" || !profile) {
    return (
      <main className="shell">
        <div className="lede">
          <h1>Report a loss.</h1>
          <p>
            First notice of loss for a Northline homeowners policy. Sign in with a sample policy number and last name.
            The agent can read only that policy.
          </p>
        </div>
        <div className="layout">
          <form className="panel fields" onSubmit={signIn}>
            <h2>Policyholder</h2>
            <div className="samples">
              {SAMPLES.map((sample) => (
                <button
                  key={sample.policyNumber}
                  type="button"
                  className="sample"
                  aria-pressed={policyNumber === sample.policyNumber}
                  onClick={() => {
                    setPolicyNumber(sample.policyNumber);
                    setLastName(sample.lastName);
                  }}
                >
                  <strong>
                    {sample.who} · {sample.policyNumber}
                  </strong>
                  <small>
                    {sample.where} · last name {sample.lastName}
                  </small>
                </button>
              ))}
            </div>
            <label>
              Policy number
              <input value={policyNumber} onChange={(event) => setPolicyNumber(event.target.value)} required />
            </label>
            <label>
              Last name
              <input value={lastName} onChange={(event) => setLastName(event.target.value)} required />
            </label>
            {error ? <p className="alert">{error}</p> : null}
            <button type="submit" disabled={pending}>
              {pending ? "Checking…" : "Open a notice"}
            </button>
            <p className="note">Synthetic policies. This is not a real insurer and it will not promise payment.</p>
          </form>
          <aside className="panel">
            <h2>What the desk collects</h2>
            <p>Date of loss, address, what happened, what was damaged, and whether anyone was injured.</p>
            <p className="note">
              Coverage is read from the numbered clauses on the signed-in policy. Injuries, unclear wording, and odd
              facts go to a person.
            </p>
          </aside>
        </div>
      </main>
    );
  }

  return (
    <main className="shell">
      <div className="row">
        <div className="lede">
          <h1>What happened?</h1>
          <p>
            {profile.namedInsured} · {profile.policyNumber}
            <span className="meta">
              {profile.premisesAddress}. In force {profile.periodStart} through {profile.periodEnd}.
            </span>
          </p>
        </div>
        <button type="button" className="text-button" onClick={() => void signOut()}>
          Sign out
        </button>
      </div>
      <div className="layout">
        <section className="panel">
          <div className="transcript" aria-live="polite">
            {turns.length === 0 ? (
              <p className="note">Tell the desk about the loss in your own words, or start from one of these.</p>
            ) : null}
            {turns.map((turn, index) => (
              <article key={`${turn.role}-${index}`} className={`bubble ${turn.role}`}>
                {turn.content}
              </article>
            ))}
          </div>
          <div className="starters">
            {STARTERS.map((starter) => (
              <button key={starter} type="button" className="starter" disabled={pending} onClick={() => void send(starter)}>
                {starter.slice(0, 72)}…
              </button>
            ))}
          </div>
          <form
            className="composer"
            onSubmit={(event) => {
              event.preventDefault();
              void send(draft);
            }}
          >
            <label>
              Message
              <textarea
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                placeholder="Date, address, what happened, damage, injuries"
                required={!attachment}
              />
            </label>
            <label>
              Photo or document, optional
              <input
                key={fileKey}
                type="file"
                accept="image/*,.pdf,.txt,.doc,.docx"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  setAttachment(file ? { name: file.name, mime: file.type || "application/octet-stream", size: file.size } : null);
                }}
              />
            </label>
            {attachment ? (
              <div className="file-row">
                <span>
                  {attachment.name} · name only, the file is not uploaded
                </span>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => {
                    setAttachment(null);
                    setFileKey((key) => key + 1);
                  }}
                >
                  Remove
                </button>
              </div>
            ) : (
              <p className="note">A file whose name looks like a police report is noted on a theft file. v1 does not read the image.</p>
            )}
            {error ? <p className="alert">{error}</p> : null}
            <button type="submit" disabled={pending}>
              {pending ? "Reading the policy…" : "Send"}
            </button>
          </form>
        </section>
        <aside className="claim-card">
          <h2>{claim ? claim.id : "No file yet"}</h2>
          {claim ? (
            <>
              <p>
                <span className={`badge ${claim.coverageResult}`}>{claim.coverageResult}</span>{" "}
                <span className={`badge ${claim.route}`}>{claim.route.replace(/_/g, " ")}</span>
              </p>
              <dl>
                <dt>Loss date</dt>
                <dd>{claim.lossDate}</dd>
                <dt>Address</dt>
                <dd>{claim.address}</dd>
                <dt>Deductible</dt>
                <dd>
                  {money(claim.deductibleEstimate)}
                  <span className="meta">{claim.deductibleNote}</span>
                </dd>
                <dt>Flags</dt>
                <dd>{claim.flags.length ? claim.flags.join(", ") : "None"}</dd>
                <dt>Documents</dt>
                <dd>{claim.documentsRequested.length ? claim.documentsRequested.join(", ") : "None requested"}</dd>
              </dl>
              {claim.citedClauses.slice(0, 2).map((clause) => (
                <p key={clause.id} className="clause">
                  <strong>{clause.id}. </strong>
                  {clause.text}
                </p>
              ))}
            </>
          ) : (
            <p className="note">When the facts are complete, the claim card shows the clause, the route, and a deductible estimate. None of that is a payment.</p>
          )}
        </aside>
      </div>
    </main>
  );
}
