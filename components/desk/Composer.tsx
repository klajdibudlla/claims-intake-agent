"use client";

import { useEffect, useRef } from "react";
import { ArrowUp, Paperclip, RotateCcw, Square, X } from "lucide-react";
import type { ReactNode } from "react";
import { fileSize } from "./model";

export function Composer({
  draft,
  pending,
  error,
  attachment,
  fileKey,
  onDraft,
  onSubmit,
  onAttach,
  onClearAttachment,
  onStop,
  onRetry,
  voice,
  voiceLive,
  voiceBar,
}: {
  draft: string;
  pending: boolean;
  error: string;
  attachment: { name: string; mime: string; size: number } | null;
  fileKey: number;
  onDraft: (value: string) => void;
  onSubmit: (text: string) => void;
  onAttach: (file: { name: string; mime: string; size: number } | null) => void;
  onClearAttachment: () => void;
  onStop: () => void;
  onRetry: () => void;
  voice: ReactNode;
  voiceLive?: boolean;
  voiceBar?: ReactNode;
}) {
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const wasPending = useRef(false);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.min(el.scrollHeight, 176)}px`;
  }, [draft]);

  useEffect(() => {
    if (wasPending.current && !pending) boxRef.current?.focus();
    wasPending.current = pending;
  }, [pending]);

  const canSend = draft.trim().length > 0 && !pending;

  return (
    <div className="px-3 pb-4 sm:px-4">
      <form
        className="mx-auto w-full max-w-[720px]"
        onSubmit={(event) => {
          event.preventDefault();
          if (canSend) onSubmit(draft);
        }}
      >
        {error ? (
          <div className="mb-2 flex items-center justify-between gap-3 px-2" role="alert">
            <p className="text-sm text-rose-200">{error}</p>
            <button
              type="button"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/10 px-3 py-1.5 text-[13px] text-ink hover:bg-white/5"
              onClick={onRetry}
            >
              <RotateCcw className="size-3.5" />
              Retry
            </button>
          </div>
        ) : null}
        <div className="rounded-[28px] border border-white/10 bg-elevated shadow-[0_20px_60px_rgba(0,0,0,0.35)] transition focus-within:border-accent/50 focus-within:shadow-[0_0_0_3px_rgba(165,180,252,0.16),0_20px_60px_rgba(0,0,0,0.35)]">
          {attachment ? (
            <div className="flex items-center justify-between gap-3 px-4 pt-3">
              <p className="min-w-0 truncate text-sm text-ink">
                {attachment.name}
                <span className="text-muted"> · {fileSize(attachment.size)} · name only</span>
              </p>
              <button
                type="button"
                className="rounded-full p-1 text-muted hover:bg-white/5 hover:text-ink"
                aria-label="Remove file"
                onClick={onClearAttachment}
              >
                <X className="size-4" />
              </button>
            </div>
          ) : null}
          {voiceLive && voiceBar ? (
            voiceBar
          ) : (
            <>
          <label htmlFor="composer" className="sr-only">
            Message
          </label>
          <textarea
            id="composer"
            ref={boxRef}
            rows={1}
            value={draft}
            maxLength={8000}
            placeholder="Date, address, what happened, damage, injuries"
            className="max-h-44 min-h-[52px] w-full resize-none bg-transparent px-4 pt-4 text-[15px] leading-6 text-ink outline-none placeholder:text-zinc-500"
            onChange={(event) => onDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                if (canSend) onSubmit(draft);
              }
            }}
          />
          <div className="flex items-center justify-between gap-2 px-2 pb-2">
            <div className="flex min-w-0 items-center gap-1">
              <input
                key={fileKey}
                ref={fileRef}
                type="file"
                tabIndex={-1}
                accept="image/*,.pdf,.txt,.doc,.docx"
                className="sr-only"
                aria-label="Photo or document, optional. The file name is kept and the bytes are not uploaded."
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  onAttach(
                    file
                      ? { name: file.name, mime: file.type || "application/octet-stream", size: file.size }
                      : null,
                  );
                }}
              />
              <button
                type="button"
                className="grid size-9 place-items-center rounded-full text-muted hover:bg-white/5 hover:text-ink"
                aria-label="Attach a file name"
                onClick={() => fileRef.current?.click()}
              >
                <Paperclip className="size-4" />
              </button>
              {voice}
            </div>
            {pending ? (
              <button
                type="button"
                className="grid size-9 place-items-center rounded-full bg-white text-zinc-950 transition hover:bg-zinc-200"
                aria-label="Stop generating"
                onClick={onStop}
              >
                <Square className="size-3.5 fill-current" />
              </button>
            ) : (
              <button
                type="submit"
                className="grid size-9 place-items-center rounded-full bg-white text-zinc-950 transition hover:bg-zinc-200 disabled:bg-white/15 disabled:text-white/40"
                disabled={!canSend}
                aria-label="Send"
              >
                <ArrowUp className="size-4" />
              </button>
            )}
          </div>
            </>
          )}
        </div>
        <p className="mt-2 px-6 text-center text-[12px] leading-5 text-muted">
          Names only — files are not uploaded. A police-report name is noted on a theft file. Not a payment decision.
        </p>
      </form>
    </div>
  );
}
