"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronRight, FileText, Loader2, Route, Search, ShieldCheck, FilePlus } from "lucide-react";
import { Badge } from "../ui/badge";
import { ClaimCard } from "./ClaimPanel";
import { STARTERS, firstName, type ChatTurn, type Profile, type ToolTrace } from "./model";

const ICONS = {
  lookup_policy: Search,
  extract_loss_facts: FileText,
  check_coverage: ShieldCheck,
  create_claim: FilePlus,
  route_claim: Route,
} as const;

function Reveal({ text, active }: { text: string; active: boolean }) {
  const [count, setCount] = useState(active ? 0 : text.length);

  useEffect(() => {
    if (!active) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setCount(text.length);
      return;
    }
    let current = 0;
    const step = Math.max(6, Math.ceil(text.length / 28));
    const id = window.setInterval(() => {
      current = Math.min(text.length, current + step);
      setCount(current);
      if (current >= text.length) window.clearInterval(id);
    }, 24);
    return () => window.clearInterval(id);
  }, [active, text]);

  const done = count >= text.length;
  return (
    <>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        {text.slice(0, count)}
        {done ? null : <span className="ml-0.5 inline-block h-[1em] w-px translate-y-px bg-accent align-middle" />}
      </span>
    </>
  );
}

function ToolStack({ tools }: { tools: ToolTrace[] }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-white/10 bg-white/[0.03]">
      <p className="border-b border-white/10 px-3 py-2 text-[11px] font-medium uppercase tracking-[0.14em] text-muted">
        What the desk did
      </p>
      <ul>
        {tools.map((tool) => {
          const Icon = ICONS[tool.name as keyof typeof ICONS] ?? FileText;
          return (
            <li key={tool.name} className="flex items-center gap-3 border-b border-white/10 px-3 py-2.5 last:border-b-0">
              <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-white/[0.04] text-muted">
                <Icon className="size-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-mono text-[12px] text-ink">{tool.name}</span>
                <span className="block truncate text-[12px] text-muted">{tool.detail}</span>
              </span>
              <Badge tone="neutral">Done</Badge>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function Transcript({
  profile,
  turns,
  pending,
  freshIndex,
  onStarter,
}: {
  profile: Profile;
  turns: ChatTurn[];
  pending: boolean;
  freshIndex: number | null;
  onStarter: (text: string) => void;
}) {
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [turns, pending]);

  if (turns.length === 0 && !pending) {
    return (
      <div className="flex h-full items-center justify-center px-4 py-10">
        <div className="w-full max-w-[640px] animate-rise">
          <p className="text-sm text-muted">Signed in to {profile.policyNumber}</p>
          <h2 className="mt-2 text-3xl font-medium tracking-tight text-ink">
            What happened, {firstName(profile.namedInsured)}?
          </h2>
          <p className="mt-3 max-w-[48ch] text-[15px] leading-7 text-muted">
            Tell me the date, the address, what was damaged, and whether anyone was injured. I can read only this
            policy, and I will not promise payment.
          </p>
          <div className="mt-8 grid gap-2">
            {STARTERS.map((starter) => (
              <button
                key={starter.title}
                type="button"
                className="group flex items-center justify-between gap-4 rounded-2xl border border-white/10 bg-white/[0.025] px-4 py-3 text-left transition hover:border-white/20 hover:bg-white/[0.05]"
                onClick={() => onStarter(starter.text)}
              >
                <span>
                  <span className="block text-sm text-ink">{starter.title}</span>
                  <span className="mt-0.5 block text-[13px] text-muted">{starter.detail}</span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-faint transition group-hover:translate-x-0.5 group-hover:text-ink" />
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-6 px-4 py-8" role="log" aria-live="polite" aria-relevant="additions">
      {turns.map((turn, index) =>
        turn.role === "user" ? (
          <article key={`user-${index}`} className="animate-rise ml-auto max-w-[85%] rounded-3xl rounded-br-lg border border-white/10 bg-white/[0.06] px-4 py-2.5">
            <p className="whitespace-pre-wrap text-[15px] leading-6 text-ink">{turn.content}</p>
            {turn.attachmentName ? (
              <p className="mt-2 text-[12px] text-muted">Attached name only: {turn.attachmentName}</p>
            ) : null}
          </article>
        ) : (
          <article key={`assistant-${index}`} className="animate-rise flex gap-3">
            <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full border border-white/10 bg-white/[0.03] text-[10px] tracking-wide text-muted">
              NL
            </span>
            <div className="min-w-0 flex-1 space-y-3">
              {turn.tools?.length ? <ToolStack tools={turn.tools} /> : null}
              <p className="whitespace-pre-wrap text-[15px] leading-7 text-zinc-100">
                <Reveal text={turn.content} active={freshIndex === index} />
              </p>
              {turn.claim ? (
                <div className="xl:hidden">
                  <ClaimCard claim={turn.claim} />
                </div>
              ) : null}
            </div>
          </article>
        ),
      )}
      {pending ? (
        <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.03] px-3 py-3" role="status">
          <span className="grid size-8 place-items-center rounded-lg bg-white/[0.04] text-accent">
            <Loader2 className="size-4 animate-spin" />
          </span>
          <span>
            <span className="block text-sm text-ink">Reading the notice</span>
            <span className="mt-1 flex items-center gap-1" aria-hidden="true">
              <span className="typing-dot size-1.5 rounded-full bg-accent" />
              <span className="typing-dot size-1.5 rounded-full bg-accent" />
              <span className="typing-dot size-1.5 rounded-full bg-accent" />
            </span>
          </span>
        </div>
      ) : null}
      <div ref={bottomRef} />
    </div>
  );
}
