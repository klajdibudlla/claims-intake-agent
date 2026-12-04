"use client";

import { useId, useState } from "react";
import { isTraceReceipt, replySourceLabel, traceChipText, type TraceReceipt, type TraceView } from "../../lib/trace-status";

function Row({ label, value }: { label: string; value: string }) {
  if (!value) return null;
  return (
    <>
      <dt className="text-faint">{label}</dt>
      <dd className="min-w-0 break-all text-ink">{value}</dd>
    </>
  );
}

function Panel({ trace, id }: { trace: TraceView; id: string }) {
  const receipt: TraceReceipt | null = isTraceReceipt(trace) ? trace : null;
  const tags = receipt ? Object.entries(receipt.tags) : [];
  return (
    <div id={id} className="glass mt-2 max-w-md rounded-2xl px-3 py-2.5 font-mono text-[11px] leading-5 text-muted">
      <dl className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 gap-y-1">
        <Row label="project" value={trace.projectId} />
        <Row label="agent" value={trace.agentId} />
        <Row label="session" value={trace.sessionId} />
        {receipt ? <Row label="trace" value={receipt.traceId ?? ""} /> : null}
        {receipt ? <Row label="time" value={receipt.timestamp} /> : null}
        <Row label="reply" value={replySourceLabel(trace.replySource)} />
        {receipt?.httpStatus ? <Row label="http" value={String(receipt.httpStatus)} /> : null}
        {receipt ? <Row label="post" value={`${receipt.latencyMs} ms`} /> : <Row label="post" value="in flight" />}
        {receipt && (receipt.promptTokens !== null || receipt.completionTokens !== null) ? (
          <Row
            label="tokens"
            value={`${receipt.promptTokens ?? "—"} in · ${receipt.completionTokens ?? "—"} out`}
          />
        ) : null}
      </dl>
      {receipt && receipt.tools.length > 0 ? (
        <ul className="mt-2 grid gap-0.5 border-t border-white/10 pt-2">
          {receipt.tools.map((tool, index) => (
            <li key={`${tool.name}-${index}`} className="flex justify-between gap-3">
              <span className="truncate text-ink">{tool.name}</span>
              <span>{tool.durationMs === null ? "—" : `${tool.durationMs} ms`}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {tags.length > 0 ? (
        <ul className="mt-2 flex flex-wrap gap-1 border-t border-white/10 pt-2">
          {tags.map(([key, value]) => (
            <li key={key} className="rounded-full bg-white/[0.06] px-2 py-0.5 text-ink">
              {key}={value}
            </li>
          ))}
        </ul>
      ) : null}
      {receipt?.url ? (
        <a href={receipt.url} target="_blank" rel="noreferrer" className="mt-2 inline-block text-accent hover:underline">
          Open trace
        </a>
      ) : null}
    </div>
  );
}

export function PrismChip({ trace }: { trace: TraceView }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const dot =
    trace.status === "sent"
      ? "bg-emerald-300"
      : trace.status === "failed"
        ? "bg-amber-300"
        : trace.status === "skipped"
          ? "bg-zinc-500"
          : "bg-accent";
  return (
    <div className="max-w-full">
      <button
        type="button"
        className="glass inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-1 text-left font-mono text-[11px] leading-4 text-muted hover:text-ink"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
      >
        <span className={`size-1.5 shrink-0 rounded-full ${dot}`} aria-hidden="true" />
        <span className={trace.status === "sending" ? "step-shimmer" : "break-words"}>{traceChipText(trace)}</span>
      </button>
      {open ? <Panel trace={trace} id={panelId} /> : null}
    </div>
  );
}

export function PrismPill({ traces }: { traces: Array<TraceView | undefined> }) {
  const known = traces.filter((item): item is TraceView => Boolean(item));
  const sent = known.filter((item) => item.status === "sent").length;
  const off = known.length > 0 && known.every((item) => item.status === "skipped");
  return (
    <p className="glass-inset inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 font-mono text-[11px] text-muted">
      <span className={`size-1.5 rounded-full ${sent > 0 ? "bg-emerald-300" : "bg-zinc-500"}`} aria-hidden="true" />
      {off ? "PRISM · off" : "PRISM · live"}
      <span className="text-ink">{sent}</span>
    </p>
  );
}
