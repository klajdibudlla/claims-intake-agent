"use client";

import { useEffect, useRef } from "react";
import { Button } from "../ui/button";
import { Badge } from "../ui/badge";

export function VoiceDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center p-4 sm:items-center" role="presentation">
      <button type="button" className="absolute inset-0 bg-black/75" aria-label="Close voice dialog" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="voice-title"
        className="animate-rise relative z-[1] w-full max-w-md rounded-3xl border border-white/15 bg-[#1c1c22] p-5 shadow-[0_30px_80px_rgba(0,0,0,0.55)]"
      >
        <div className="flex items-center gap-2">
          <h2 id="voice-title" className="text-lg font-medium tracking-tight text-ink">
            Voice intake
          </h2>
          <Badge tone="planned">Planned</Badge>
        </div>
        <p className="mt-3 text-sm leading-6 text-muted">
          ElevenLabs is the second way in. It will collect the same notice by voice and call the same tools: lookup
          policy, extract the loss, check coverage, file the claim, and route it.
        </p>
        <p className="mt-3 text-sm leading-6 text-ink">
          This screen does not open the microphone and it does not place a call.
        </p>
        <Button ref={closeRef} className="mt-5 w-full" onClick={onClose}>
          Close
        </Button>
      </div>
    </div>
  );
}
