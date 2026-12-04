"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ConversationProvider, useConversation } from "@elevenlabs/react";
import { Mic, MicOff, PhoneOff } from "lucide-react";
import { cn } from "../ui/cn";

export function VoiceControls({
  agentId,
  onTranscript,
  children,
}: {
  agentId: string;
  onTranscript: (role: "user" | "assistant", text: string, key: string) => void;
  children: (voice: ReactNode) => ReactNode;
}) {
  if (!agentId) {
    return <>{children(<VoiceUnavailable />)}</>;
  }
  return (
    <ConversationProvider agentId={agentId}>
      <LiveVoice onTranscript={onTranscript}>{children}</LiveVoice>
    </ConversationProvider>
  );
}

function VoiceUnavailable() {
  return (
    <span className="group relative">
      <button
        type="button"
        disabled
        title="Voice not configured"
        className="inline-flex h-9 cursor-not-allowed items-center gap-2 rounded-full px-2.5 text-[13px] text-muted opacity-40"
      >
        <Mic className="size-4" />
        Voice
      </button>
      <span className="pointer-events-none absolute bottom-full left-0 z-10 mb-1 hidden whitespace-nowrap rounded-md border border-white/10 bg-black px-2 py-1 text-[11px] text-ink group-hover:block group-focus-within:block">
        Voice not configured
      </span>
    </span>
  );
}

function LiveVoice({
  onTranscript,
  children,
}: {
  onTranscript: (role: "user" | "assistant", text: string, key: string) => void;
  children: (voice: ReactNode) => ReactNode;
}) {
  const [error, setError] = useState("");
  const [starting, setStarting] = useState(false);
  const onTranscriptRef = useRef(onTranscript);
  onTranscriptRef.current = onTranscript;
  const conversation = useConversation({
    onMessage: (payload) => {
      const text = payload.message?.trim() ?? "";
      if (!text) return;
      const role = payload.role === "user" || payload.source === "user" ? "user" : "assistant";
      const key = payload.response_id || `${role}-${payload.event_id ?? text}`;
      onTranscriptRef.current(role, text, key);
    },
    onError: (message: string) => {
      setError(message || "The voice call failed.");
      setStarting(false);
    },
  });
  const endRef = useRef(conversation.endSession);
  endRef.current = conversation.endSession;
  useEffect(
    () => () => {
      try {
        endRef.current();
      } catch {
        // The call was already closed.
      }
    },
    [],
  );

  const live = conversation.status === "connecting" || conversation.status === "connected";
  const phase =
    conversation.status === "connecting" || starting
      ? "connecting"
      : conversation.status === "error"
        ? "error"
        : conversation.isMuted
          ? "muted"
          : conversation.mode === "speaking"
            ? "speaking"
            : conversation.status === "connected"
              ? "listening"
              : "idle";

  async function begin() {
    setError("");
    setStarting(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((track) => track.stop());
      await Promise.resolve(conversation.startSession());
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Microphone permission is required.";
      setError(message);
    } finally {
      setStarting(false);
    }
  }

  const label =
    phase === "connecting"
      ? "Connecting"
      : phase === "listening"
        ? "Listening"
        : phase === "speaking"
          ? "Speaking"
          : phase === "muted"
            ? "Muted"
            : phase === "error"
              ? "Voice error"
              : "Voice";

  const button = (
    <span className="relative inline-flex items-center">
      {live || error ? (
        <span className="absolute bottom-full left-0 z-10 mb-2 flex w-max items-center gap-2 rounded-full border border-white/10 bg-[#1c1c22] px-2 py-1 text-[12px] text-ink shadow-lg">
          <span className={cn(phase === "error" && "text-rose-200")}>{error && phase === "idle" ? "Voice error" : label}</span>
          {conversation.status === "connected" ? (
            <button
              type="button"
              className="rounded-full px-2 py-1 text-muted hover:bg-white/5 hover:text-ink"
              aria-pressed={conversation.isMuted}
              onClick={() => conversation.setMuted(!conversation.isMuted)}
            >
              {conversation.isMuted ? "Unmute" : "Mute"}
            </button>
          ) : null}
          {live ? (
            <button
              type="button"
              className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-rose-200 hover:bg-white/5"
              onClick={() => conversation.endSession()}
            >
              <PhoneOff className="size-3.5" />
              End
            </button>
          ) : null}
        </span>
      ) : null}
      <button
        type="button"
        className={cn(
          "inline-flex h-9 items-center gap-2 rounded-full px-2.5 text-[13px] text-muted hover:bg-white/5 hover:text-ink",
          phase === "listening" && "mic-pulse text-accent",
          phase === "speaking" && "mic-pulse-speak text-emerald-200",
          phase === "connecting" && "mic-pulse text-accent",
          phase === "muted" && "text-zinc-400",
        )}
        aria-label={live ? `Voice call, ${label}` : "Start voice call"}
        aria-pressed={live}
        onClick={() => {
          if (live) return;
          void begin();
        }}
      >
        {phase === "muted" ? <MicOff className="size-4" /> : <Mic className="size-4" />}
        {label}
      </button>
    </span>
  );

  return <>{children(button)}</>;
}
