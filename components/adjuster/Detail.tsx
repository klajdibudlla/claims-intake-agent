"use client";

import { useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { DOCUMENT_OPTIONS, documentLabel, statusLabel } from "../../lib/claim-meta";
import { explainRoute } from "../../lib/routing";
import { perilLabel } from "../../lib/format";
import type { AuditAction, Claim } from "../../lib/types";
import { PrismChip } from "../desk/PrismChip";
import { isTraceReceipt } from "../../lib/trace-status";
import { Badge, toneFor } from "../ui/badge";
import { Button } from "../ui/button";

const panel = "glass-inset rounded-2xl";
const fieldClass =
  "w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-ink outline-none placeholder:text-zinc-500 focus:border-accent/60";

function when(iso: string): string {
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return iso;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(time);
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={`${panel} p-4`}>
      <h2 className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted">{title}</h2>
      <div className="mt-3">{children}</div>
    </section>
  );
}

export function ClaimDetail({
  claim,
  onUpdated,
  onUnauthorized,
}: {
  claim: Claim;
  onUpdated: (claim: Claim) => void;
  onUnauthorized: () => void;
}) {
  const [action, setAction] = useState<AuditAction | null>(null);
  const [reason, setReason] = useState("");
  const [documents, setDocuments] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const decided = claim.status === "approved" || claim.status === "denied";

  function choose(next: AuditAction) {
    setAction(next);
    setError("");
    setReason("");
    setDocuments(claim.documentsRequested.filter((id) => DOCUMENT_OPTIONS.some((option) => option.id === id)));
  }

  async function submit() {
    if (!action) return;
    setPending(true);
    setError("");
    try {
      const response = await fetch(`/api/adjuster/claims/${claim.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, reason, documents: action === "request_info" ? documents : [] }),
      });
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      const body = (await response.json().catch(() => ({}))) as { error?: string; claim?: Claim };
      if (!response.ok || !body.claim) {
        setError(typeof body.error === "string" ? body.error : "The decision was not saved.");
        return;
      }
      setAction(null);
      setReason("");
      onUpdated(body.claim);
    } catch {
      setError("The desk could not be reached.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="grid gap-3">
      <div className={`${panel} p-4`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="font-mono text-sm text-ink">{claim.id}</p>
            <p className="mt-1 text-sm text-muted">
              {claim.insuredName} · {claim.policyNumber}
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Badge tone={toneFor(claim.status)}>{statusLabel(claim.status)}</Badge>
            {claim.decision ? <Badge tone="human">Decision by human adjuster</Badge> : null}
          </div>
        </div>
        <p className="mt-3 text-[12px] leading-5 text-muted">
          The intake agent does not approve or deny. A decision on this desk is a person&apos;s.
        </p>
      </div>

      <Section title="Loss facts">
        <dl className="grid grid-cols-[96px_1fr] gap-x-3 gap-y-2 text-sm">
          <dt className="text-muted">Date</dt>
          <dd className="text-ink">{claim.lossDate || "Unknown"}</dd>
          <dt className="text-muted">Address</dt>
          <dd className="text-ink">{claim.address || "Unknown"}</dd>
          <dt className="text-muted">Peril</dt>
          <dd className="text-ink">{perilLabel(claim.peril)}</dd>
          <dt className="text-muted">Damage</dt>
          <dd className="text-ink">{claim.damageDescription || "Not described"}</dd>
          <dt className="text-muted">Injuries</dt>
          <dd className="text-ink">{claim.injuries ? "Reported" : "None reported"}</dd>
        </dl>
        <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-ink">{claim.narrative}</p>
      </Section>

      <Section title="Coverage">
        <div className="flex flex-wrap gap-1.5">
          <Badge tone={toneFor(claim.coverageResult)}>
            {claim.coverageResult.charAt(0).toUpperCase() + claim.coverageResult.slice(1)}
          </Badge>
        </div>
        <p className="mt-3 text-sm leading-6 text-ink">{claim.rationale}</p>
        {claim.citedClauses.length ? (
          <div className="mt-3 grid gap-3">
            {claim.citedClauses.map((clause) => (
              <blockquote key={clause.id} className="border-l border-white/15 pl-3">
                <p className="text-[12px] text-muted">
                  <span className="font-mono">{clause.id}</span>
                  {clause.title ? <span> · {clause.title}</span> : null}
                </p>
                <p className="mt-1 text-sm leading-6 text-zinc-300">{clause.text}</p>
              </blockquote>
            ))}
          </div>
        ) : (
          <p className="mt-3 text-sm text-muted">No clause was cited.</p>
        )}
      </Section>

      <Section title="Documents and flags">
        <p className="text-sm text-ink">
          {claim.documentsRequested.length
            ? claim.documentsRequested.map((id) => documentLabel(id)).join(", ")
            : "No documents requested."}
        </p>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {claim.flags.length ? (
            claim.flags.map((flag) => (
              <Badge key={flag} tone="neutral">
                {flag.replaceAll("_", " ")}
              </Badge>
            ))
          ) : (
            <span className="text-sm text-muted">No flags.</span>
          )}
        </div>
      </Section>

      <Section title="Why this route">
        <p className="text-sm leading-6 text-ink">{explainRoute(claim.route, claim.routeReasons)}</p>
      </Section>

      <Section title="Customer conversation">
        {claim.transcript.length ? (
          <ol className="grid gap-2">
            {claim.transcript.map((turn, index) => (
              <li key={`${turn.role}-${index}`} className="text-sm leading-6">
                <span className="text-[11px] uppercase tracking-[0.12em] text-muted">
                  {turn.role === "user" ? "Customer" : "Desk"}
                </span>
                <p className="mt-1 whitespace-pre-wrap text-ink">{turn.content}</p>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm text-muted">No transcript was stored with this file.</p>
        )}
      </Section>

      <Section title="AI steps">
        {claim.trace.length ? (
          <ol className="grid gap-2">
            {claim.trace.map((step) => (
              <li key={`${step.step}-${step.tool}`} className="border-b border-white/10 pb-2 last:border-b-0 last:pb-0">
                <p className="text-sm text-ink">
                  <span className="font-mono text-[12px] text-muted">{step.step}.</span> {step.label}
                </p>
                <p className="mt-0.5 text-[13px] leading-5 text-muted">{step.detail}</p>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm text-muted">No step trace was stored with this file.</p>
        )}
      </Section>

      <Section title="Audit">
        {claim.audit.length ? (
          <ol className="grid gap-3">
            {claim.audit.map((event, index) => {
              const trace = claim.updates[index]?.trace;
              return (
              <li key={event.id}>
                <p className="text-sm text-ink">
                  {event.actorName} · {event.action.replaceAll("_", " ")} · {when(event.at)}
                </p>
                {event.reason ? <p className="mt-1 text-sm leading-6 text-muted">{event.reason}</p> : null}
                {event.documents.length ? (
                  <p className="mt-1 text-[12px] text-muted">{event.documents.map((id) => documentLabel(id)).join(", ")}</p>
                ) : null}
                {isTraceReceipt(trace) ? (
                  <div className="mt-2">
                    <PrismChip trace={trace} />
                  </div>
                ) : null}
              </li>
              );
            })}
          </ol>
        ) : (
          <p className="text-sm text-muted">No adjuster action yet.</p>
        )}
      </Section>

      <Section title="Decision">
        {decided && claim.decision ? (
          <div>
            <Badge tone="human">Decision by human adjuster</Badge>
            <p className="mt-3 text-sm leading-6 text-ink">
              {claim.decision.adjusterName} {claim.decision.outcome} this file
              {claim.decision.reason ? `: ${claim.decision.reason}` : "."}
            </p>
          </div>
        ) : (
          <div>
            <div className="flex flex-wrap gap-2">
              {(["approve", "deny", "request_info", "escalate"] as const).map((item) => (
                <Button key={item} size="sm" variant={action === item ? "primary" : "outline"} onClick={() => choose(item)}>
                  {item === "request_info" ? "Request info" : item === "approve" ? "Approve" : item === "deny" ? "Deny" : "Escalate"}
                </Button>
              ))}
            </div>
            {action === "request_info" ? (
              <fieldset className="mt-4 grid gap-2">
                <legend className="text-sm text-muted">Documents to request</legend>
                {DOCUMENT_OPTIONS.map((option) => (
                  <label key={option.id} className="flex items-center gap-2 text-sm text-ink">
                    <input
                      type="checkbox"
                      className="size-4 accent-accent"
                      checked={documents.includes(option.id)}
                      onChange={(event) => {
                        setDocuments((current) =>
                          event.target.checked ? [...current, option.id] : current.filter((id) => id !== option.id),
                        );
                      }}
                    />
                    {option.label}
                  </label>
                ))}
              </fieldset>
            ) : null}
            {action && action !== "approve" ? (
              <label className="mt-4 grid gap-1.5 text-sm text-muted" htmlFor="decision-reason">
                {action === "deny" ? "Reason for the denial" : action === "escalate" ? "Reason for the escalation" : "Note"}
                <textarea
                  id="decision-reason"
                  className={`${fieldClass} min-h-24`}
                  value={reason}
                  required={action === "deny" || action === "escalate"}
                  onChange={(event) => setReason(event.target.value)}
                />
              </label>
            ) : null}
            {action === "approve" ? (
              <label className="mt-4 grid gap-1.5 text-sm text-muted" htmlFor="decision-note">
                Note, optional
                <textarea id="decision-note" className={`${fieldClass} min-h-20`} value={reason} onChange={(event) => setReason(event.target.value)} />
              </label>
            ) : null}
            {error ? (
              <p className="mt-3 text-sm text-rose-200" role="alert">
                {error}
              </p>
            ) : null}
            {action ? (
              <Button className="mt-4" disabled={pending} onClick={() => void submit()}>
                {pending ? <Loader2 className="animate-spin" /> : null}
                {pending ? "Saving" : "Record decision"}
              </Button>
            ) : (
              <p className="mt-3 text-sm text-muted">Choose an action. Deny and escalate need a reason.</p>
            )}
          </div>
        )}
      </Section>
    </div>
  );
}
