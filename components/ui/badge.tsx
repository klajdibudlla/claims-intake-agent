import type { ReactNode } from "react";
import { cn } from "./cn";

const tones = {
  covered: "border-emerald-400/25 bg-emerald-400/10 text-emerald-300",
  excluded: "border-rose-400/25 bg-rose-400/10 text-rose-200",
  unclear: "border-amber-300/25 bg-amber-300/10 text-amber-100",
  fast_track: "border-emerald-400/25 bg-emerald-400/10 text-emerald-300",
  adjuster_review: "border-amber-300/25 bg-amber-300/10 text-amber-100",
  human_escalation: "border-rose-400/25 bg-rose-400/10 text-rose-200",
  submitted: "border-white/10 bg-white/[0.04] text-zinc-300",
  in_review: "border-sky-300/25 bg-sky-300/10 text-sky-100",
  info_requested: "border-amber-300/25 bg-amber-300/10 text-amber-100",
  approved: "border-emerald-400/25 bg-emerald-400/10 text-emerald-300",
  denied: "border-rose-400/25 bg-rose-400/10 text-rose-200",
  high: "border-rose-400/25 bg-rose-400/10 text-rose-200",
  normal: "border-amber-300/25 bg-amber-300/10 text-amber-100",
  low: "border-white/10 bg-white/[0.04] text-zinc-300",
  human: "border-accent/40 bg-accent/15 text-accent",
  neutral: "border-white/10 bg-white/[0.04] text-zinc-300",
  planned: "border-accent/30 bg-accent/10 text-accent",
} as const;

export type BadgeTone = keyof typeof tones;

export function Badge({
  tone = "neutral",
  className,
  children,
}: {
  tone?: BadgeTone;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium uppercase tracking-[0.08em]",
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function toneFor(value: string): BadgeTone {
  if (value in tones && value !== "neutral" && value !== "planned") return value as BadgeTone;
  return "neutral";
}
