"use client";

import { useEffect, useRef, useState } from "react";
import { BadgeCheck, Check, ChevronDown, FilePlus, FileText, Search, Shield, Signpost, X } from "lucide-react";
import type { ToolStatus, ToolTrace } from "./model";
import { ShimmerText } from "./ShimmerText";
import { cn } from "../ui/cn";

const ICONS = {
  lookup_policy: Search,
  extract_loss_facts: FileText,
  check_coverage: Shield,
  create_claim: FilePlus,
  route_claim: Signpost,
  rules_engine: BadgeCheck,
} as const;

function formatElapsed(ms: number): string {
  const seconds = Math.max(0, ms) / 1000;
  if (seconds < 10) return `${seconds.toFixed(1)}s`;
  return `${Math.round(seconds)}s`;
}

function statusWord(status: ToolStatus): string {
  if (status === "running") return "Running";
  if (status === "refused") return "Refused";
  if (status === "needs_info") return "Needs info";
  if (status === "error") return "Error";
  return "Done";
}

function Mark({ status }: { status: ToolStatus }) {
  if (status === "running") {
    return <span className="step-spinner" aria-hidden="true" />;
  }
  if (status === "refused" || status === "error") {
    return (
      <span className="grid size-4 place-items-center rounded-full bg-rose-400/15 text-rose-300" aria-hidden="true">
        <X className="size-3" />
      </span>
    );
  }
  if (status === "needs_info") {
    return <span className="size-2.5 rounded-full bg-amber-300" aria-hidden="true" />;
  }
  return (
    <span className="check-pop grid size-4 place-items-center rounded-full bg-emerald-400/15 text-emerald-300" aria-hidden="true">
      <Check className="size-3" />
    </span>
  );
}

export function StepsCard({ steps, settled }: { steps: ToolTrace[]; settled: boolean }) {
  const [open, setOpen] = useState(true);
  const [elapsed, setElapsed] = useState<number | null>(null);
  const started = useRef<number | null>(null);
  const running = steps.some((step) => (step.status ?? "done") === "running");

  if (started.current === null) started.current = performance.now();

  useEffect(() => {
    if (!settled || running || elapsed !== null || started.current === null) return;
    setElapsed(performance.now() - started.current);
    setOpen(false);
  }, [settled, running, elapsed]);

  useEffect(() => {
    if (running) setOpen(true);
  }, [running]);

  if (!steps.length) return null;

  if (!open && !running) {
    return (
      <button
        type="button"
        className="glass flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left text-[13px] text-zinc-200"
        aria-expanded={false}
        onClick={() => setOpen(true)}
      >
        <span className="flex items-center gap-1" aria-hidden="true">
          {steps.map((step) => (
            <Mark key={step.id ?? step.name} status={step.status ?? "done"} />
          ))}
        </span>
        <span className="min-w-0 flex-1 truncate">
          Handled in {steps.length} {steps.length === 1 ? "step" : "steps"}
          {elapsed !== null ? ` · ${formatElapsed(elapsed)}` : ""}
        </span>
        <ChevronDown className="size-4 shrink-0 text-muted" />
      </button>
    );
  }

  return (
    <div className="glass overflow-hidden rounded-2xl">
      <div className="flex items-center justify-between gap-3 border-b border-white/10 px-3 py-2">
        <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted">How I handled this</p>
        {!running && settled ? (
          <button type="button" className="text-[12px] text-muted hover:text-ink" aria-expanded onClick={() => setOpen(false)}>
            Hide
          </button>
        ) : null}
      </div>
      <ol>
        {steps.map((step, index) => {
          const status = step.status ?? "done";
          const Icon = ICONS[step.name as keyof typeof ICONS] ?? FileText;
          const active = status === "running";
          return (
            <li
              key={step.id ?? `${step.name}-${index}`}
              className={cn("step-in flex items-start gap-3 border-b border-white/10 px-3 py-2.5 last:border-b-0", active && "bg-accent/[0.07]")}
              style={{ animationDelay: `${Math.min(index, 8) * 45}ms` }}
            >
              <span
                className={cn(
                  "mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg",
                  status === "refused" || status === "error" ? "bg-rose-400/10 text-rose-200" : "bg-white/[0.04] text-muted",
                  active && "text-accent",
                )}
              >
                <Icon className="size-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] text-ink">
                  {active ? <ShimmerText>{step.label}</ShimmerText> : step.label}
                </span>
                {step.detail ? <span className="mt-0.5 block text-[12px] leading-5 text-muted">{step.detail}</span> : null}
                <details className="mt-1">
                  <summary className="cursor-pointer text-[11px] text-faint hover:text-muted">Details</summary>
                  <p className="mt-1 font-mono text-[11px] text-faint" title={step.name}>
                    {step.name}
                  </p>
                </details>
              </span>
              <span className="mt-1 flex shrink-0 items-center gap-2">
                <span className="sr-only">{statusWord(status)}</span>
                <Mark key={`${step.id ?? step.name}-${status}`} status={status} />
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
