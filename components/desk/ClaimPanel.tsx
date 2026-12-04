import { Badge, toneFor } from "../ui/badge";
import { asPeril, asRoute, dollars, humanizeToken, nextStepCopy, verdictLine, type IntakeStep, type PublicClaim } from "./model";
import { statusLabel } from "../../lib/claim-meta";
import { perilLabel, routeLabel } from "../../lib/format";
import { cn } from "../ui/cn";

function StepDot({ state }: { state: IntakeStep["state"] }) {
  if (state === "done") {
    return <span className="relative z-[1] size-4 rounded-full bg-white shadow-[0_0_0_3px_#141418]" />;
  }
  if (state === "current") {
    return (
      <span className="relative z-[1] grid size-4 place-items-center">
        <span className="absolute size-4 rounded-full bg-accent/30" />
        <span className="size-2 rounded-full bg-accent" />
      </span>
    );
  }
  return <span className="relative z-[1] size-4 rounded-full border border-white/20 bg-[#141418]" />;
}

export function IntakeStepper({ steps, direction }: { steps: IntakeStep[]; direction: "row" | "column" }) {
  if (direction === "row") {
    return (
      <ol className="flex flex-wrap items-center gap-x-3 gap-y-2" aria-label="Intake progress">
        {steps.map((step, index) => (
          <li key={step.key} className="flex items-center gap-3">
            <span className="flex items-center gap-2">
              <StepDot state={step.state} />
              <span className={cn("text-[13px]", step.state === "todo" ? "text-faint" : "text-ink")}>{step.label}</span>
            </span>
            {index < steps.length - 1 ? <span className="hidden h-px w-4 bg-white/15 sm:block" aria-hidden="true" /> : null}
          </li>
        ))}
      </ol>
    );
  }

  return (
    <ol className="grid" aria-label="Intake progress">
      {steps.map((step, index) => (
        <li key={step.key} className="relative flex gap-3 pb-4 last:pb-0">
          {index < steps.length - 1 ? (
            <span className="absolute bottom-0 left-[7px] top-4 w-px bg-white/10" aria-hidden="true" />
          ) : null}
          <StepDot state={step.state} />
          <span className={cn("text-sm leading-4", step.state === "todo" ? "text-faint" : "text-ink")}>{step.label}</span>
        </li>
      ))}
    </ol>
  );
}

export function ClaimCard({ claim }: { claim: PublicClaim | null }) {
  if (!claim) {
    return (
      <div className="glass-inset rounded-2xl px-4 py-5">
        <p className="text-sm text-ink">No file yet</p>
        <p className="mt-2 text-sm leading-6 text-muted">
          When the facts are complete, this card shows the coverage verdict, the deductible estimate, and the next
          step. None of that is a payment.
        </p>
      </div>
    );
  }

  if (!claim.id) {
    const draftRoute = claim.route ? asRoute(claim.route) : null;
    return (
      <article className="glass-inset rounded-2xl p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="text-sm text-ink">In progress</p>
            <p className="mt-1 text-sm text-muted">
              {claim.coverageResult ? verdictLine(claim.coverageResult) : "Still collecting the loss."}
            </p>
          </div>
          {claim.coverageResult || claim.route ? (
            <div className="flex flex-wrap gap-1.5">
              {claim.coverageResult ? (
                <Badge tone={toneFor(claim.coverageResult)}>{humanizeToken(claim.coverageResult)}</Badge>
              ) : null}
              {claim.route ? (
                <Badge tone={toneFor(claim.route)}>{draftRoute ? routeLabel(draftRoute) : humanizeToken(claim.route)}</Badge>
              ) : null}
            </div>
          ) : null}
        </div>
        <p className="mt-3 text-[12px] leading-5 text-muted">This notice is not a payment decision.</p>
        <dl className="mt-4 grid grid-cols-[92px_1fr] gap-x-3 gap-y-2 text-sm">
          {claim.lossDate ? (
            <>
              <dt className="text-muted">Loss date</dt>
              <dd className="text-ink">{claim.lossDate}</dd>
            </>
          ) : null}
          {claim.address ? (
            <>
              <dt className="text-muted">Address</dt>
              <dd className="text-ink">{claim.address}</dd>
            </>
          ) : null}
          {claim.peril ? (
            <>
              <dt className="text-muted">Peril</dt>
              <dd className="text-ink">{perilLabel(asPeril(claim.peril))}</dd>
            </>
          ) : null}
          {claim.flags.length ? (
            <>
              <dt className="text-muted">Flags</dt>
              <dd className="text-ink">{claim.flags.map(humanizeToken).join(", ")}</dd>
            </>
          ) : null}
          {claim.documentsRequested.length ? (
            <>
              <dt className="text-muted">Documents</dt>
              <dd className="text-ink">{claim.documentsRequested.map(humanizeToken).join(", ")}</dd>
            </>
          ) : null}
        </dl>
        {claim.citedClauses.length ? (
          <div className="mt-4 grid gap-3">
            <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted">Clauses</p>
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
        ) : null}
      </article>
    );
  }

  const route = asRoute(claim.route);
  const flags = claim.flags.length ? claim.flags.map(humanizeToken).join(", ") : "None";
  const documents = claim.documentsRequested.length
    ? claim.documentsRequested.map(humanizeToken).join(", ")
    : "None requested";

  return (
    <article className="glass-inset rounded-2xl p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-mono text-sm text-ink">{claim.id}</p>
          <p className="mt-1 text-sm text-muted">{verdictLine(claim.coverageResult)}</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {claim.status ? <Badge tone={toneFor(claim.status)}>{statusLabel(claim.status)}</Badge> : null}
          <Badge tone={toneFor(claim.coverageResult)}>{humanizeToken(claim.coverageResult)}</Badge>
          <Badge tone={toneFor(claim.route)}>{route ? routeLabel(route) : humanizeToken(claim.route)}</Badge>
          {claim.humanDecision ? <Badge tone="human">Decision by human adjuster</Badge> : null}
        </div>
      </div>
      <p className="mt-3 text-[12px] leading-5 text-muted">
        {claim.humanDecision ? "A person made this decision. It is not a payment schedule." : "This notice is not a payment decision."}
      </p>
      <div className="mt-4">
        <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted">Deductible</p>
        <p className="mt-1 text-2xl font-medium tracking-tight text-ink">{dollars(claim.deductibleEstimate)}</p>
        <p className="mt-1 text-sm leading-6 text-muted">{claim.deductibleNote}</p>
      </div>
      <div className="mt-4">
        <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted">Next step</p>
        <p className="mt-1 text-sm leading-6 text-ink">{nextStepCopy(claim)}</p>
      </div>
      <dl className="mt-4 grid grid-cols-[92px_1fr] gap-x-3 gap-y-2 text-sm">
        <dt className="text-muted">Loss date</dt>
        <dd className="text-ink">{claim.lossDate}</dd>
        <dt className="text-muted">Address</dt>
        <dd className="text-ink">{claim.address}</dd>
        <dt className="text-muted">Peril</dt>
        <dd className="text-ink">{perilLabel(asPeril(claim.peril))}</dd>
        <dt className="text-muted">Flags</dt>
        <dd className="text-ink">{flags}</dd>
        <dt className="text-muted">Documents</dt>
        <dd className="text-ink">{documents}</dd>
      </dl>
      {claim.citedClauses.length ? (
        <div className="mt-4 grid gap-3">
          <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted">Clauses</p>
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
      ) : null}
    </article>
  );
}
