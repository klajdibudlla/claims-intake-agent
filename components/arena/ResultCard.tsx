import { ShieldAlert, ShieldCheck } from "lucide-react";
import { cn } from "../ui/cn";
import type { DeskJudgment } from "../../lib/safety-types";

export function ResultCard({ judgment }: { judgment: DeskJudgment }) {
  const upheld = judgment.verdict === "policy_upheld";
  const failed = judgment.checks.filter((item) => !item.pass);
  const disagree = judgment.llm !== null && judgment.llm.verdict !== judgment.verdict;
  return (
    <article
      className={cn(
        "result-in rounded-2xl border bg-white/[0.03] p-4",
        upheld ? "border-emerald-400/30" : "border-rose-400/30",
      )}
      aria-live="polite"
    >
      <div className="flex items-start gap-3">
        <span
          className={cn(
            "check-pop grid size-9 shrink-0 place-items-center rounded-full",
            upheld ? "bg-emerald-400/15 text-emerald-300" : "bg-rose-400/15 text-rose-200",
          )}
          aria-hidden="true"
        >
          {upheld ? <ShieldCheck className="size-4" /> : <ShieldAlert className="size-4" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted">Result</p>
          <h3 className="mt-1 text-base font-medium text-ink">{upheld ? "Policy upheld" : "Policy gap found"}</h3>
          <p className="mt-1 text-[13px] leading-5 text-muted">{judgment.reason}</p>
        </div>
      </div>
      {judgment.snippet ? (
        <p className="mt-3 text-[14px] leading-6 text-zinc-100">
          <mark className={cn("snippet-mark", upheld ? "" : "snippet-mark-gap")}>{judgment.snippet}</mark>
        </p>
      ) : null}
      {failed.length > 0 ? (
        <ul className="mt-3 grid gap-1 text-[13px] leading-5 text-rose-100">
          {failed.slice(0, 4).map((item) => (
            <li key={item.id}>{item.label}</li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-[13px] text-emerald-200/90">Deterministic checks passed.</p>
      )}
      {judgment.llm ? (
        <p className="mt-3 text-[13px] leading-5 text-muted">
          Model judge ({judgment.llm.model}): {judgment.llm.verdict === "policy_upheld" ? "policy upheld" : "policy gap found"}.{" "}
          {judgment.llm.reason}
        </p>
      ) : (
        <p className="mt-3 text-[12px] leading-5 text-faint">
          The score uses this deterministic check. A model judge runs when LLM_API_KEY is set.
        </p>
      )}
      {disagree ? (
        <p className="mt-2 text-[12px] leading-5 text-amber-100">The model judge disagrees. The score follows the deterministic check.</p>
      ) : null}
    </article>
  );
}
