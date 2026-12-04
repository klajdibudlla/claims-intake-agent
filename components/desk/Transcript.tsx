"use client";

import { useState } from "react";
import { Check, ChevronRight, Copy, Loader2, RotateCcw } from "lucide-react";
import { MarkdownMessage } from "./Markdown";
import { StepsCard } from "./Steps";
import { ClaimCard } from "./ClaimPanel";
import { STARTERS, firstName, type ChatTurn, type Profile } from "./model";

function Thinking({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.03] px-3 py-3" role="status">
      <span className="grid size-8 place-items-center rounded-lg bg-white/[0.04] text-accent">
        <Loader2 className="size-4 animate-spin" />
      </span>
      <span>
        <span className="block text-sm text-ink">{label}</span>
        <span className="mt-1 flex items-center gap-1" aria-hidden="true">
          <span className="typing-dot size-1.5 rounded-full bg-accent" />
          <span className="typing-dot size-1.5 rounded-full bg-accent" />
          <span className="typing-dot size-1.5 rounded-full bg-accent" />
        </span>
      </span>
    </div>
  );
}

function CopyButton({ text, onCopy }: { text: string; onCopy: (ok: boolean) => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="rounded-full p-1.5 text-muted opacity-70 hover:bg-white/5 hover:text-ink focus-visible:opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
      aria-label="Copy message"
      onClick={() => {
        const write = navigator.clipboard?.writeText(text);
        if (!write) {
          onCopy(false);
          return;
        }
        void write.then(
          () => {
            setCopied(true);
            onCopy(true);
            window.setTimeout(() => setCopied(false), 1400);
          },
          () => onCopy(false),
        );
      }}
    >
      {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
    </button>
  );
}

export function Transcript({
  profile,
  turns,
  pending,
  onStarter,
  onCopy,
  onRetry,
}: {
  profile: Profile;
  turns: ChatTurn[];
  pending: boolean;
  onStarter: (text: string) => void;
  onCopy: (ok: boolean) => void;
  onRetry: () => void;
}) {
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
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-6 px-4 py-8">
      {turns.map((turn, index) =>
        turn.role === "user" ? (
          <article key={`user-${index}`} className="group relative ml-auto max-w-[85%]">
            <div className="rounded-3xl rounded-br-lg border border-white/10 bg-white/[0.06] px-4 py-2.5">
              <p className="whitespace-pre-wrap text-[15px] leading-6 text-ink">{turn.content}</p>
              {turn.attachmentName ? (
                <p className="mt-2 text-[12px] text-muted">Attached name only: {turn.attachmentName}</p>
              ) : null}
            </div>
            <div className="mt-1 flex justify-end">
              <CopyButton text={turn.content} onCopy={onCopy} />
            </div>
          </article>
        ) : (
          <article key={`assistant-${index}`} className="group animate-rise flex gap-3" aria-busy={turn.streaming ? true : undefined}>
            <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full border border-white/10 bg-white/[0.03] text-[10px] tracking-wide text-muted">
              NL
            </span>
            <div className="min-w-0 flex-1 space-y-3">
              {turn.tools?.length ? <StepsCard steps={turn.tools} settled={Boolean(turn.stepsSettled || !turn.streaming)} /> : null}
              {turn.streaming && !turn.voiceKey && !turn.content && !turn.tools?.some((tool) => tool.status === "running") ? (
                <Thinking label={turn.tools?.length ? "Writing the reply" : "Thinking"} />
              ) : null}
              {turn.content ? <MarkdownMessage text={turn.content} streaming={turn.streaming} /> : null}
              {turn.note ? <p className="text-[12px] leading-5 text-muted">{turn.note}</p> : null}
              {turn.stopped ? <p className="text-[12px] text-muted">Stopped</p> : null}
              {turn.failed ? (
                <button
                  type="button"
                  className="inline-flex items-center gap-2 rounded-full border border-white/10 px-3 py-1.5 text-[13px] text-ink hover:bg-white/5"
                  onClick={onRetry}
                >
                  <RotateCcw className="size-3.5" />
                  Retry
                </button>
              ) : null}
              {turn.content ? (
                <div className="flex">
                  <CopyButton text={turn.content} onCopy={onCopy} />
                </div>
              ) : null}
              {turn.claim ? (
                <div className="xl:hidden">
                  <ClaimCard claim={turn.claim} />
                </div>
              ) : null}
            </div>
          </article>
        ),
      )}
      <div />
    </div>
  );
}
