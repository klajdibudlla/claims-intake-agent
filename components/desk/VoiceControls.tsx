"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ConversationProvider, useConversation } from "@elevenlabs/react";
import { Mic, MicOff, PhoneOff } from "lucide-react";
import { cn } from "../ui/cn";
import { isDeskTool, isGoodbye, routeClaimReady, type VoiceSignal } from "./voiceDesk";

const ROUTE_GRACE_MS = 12000;
const AFTER_SUMMARY_MS = 1600;
const GOODBYE_MAX_MS = 8000;
const AFTER_FAREWELL_MS = 800;

export type VoiceSlot = {
  live: boolean;
  button: ReactNode;
  bar: ReactNode | null;
};

type BusEvent = { id?: string; seq?: number; tool?: string; output?: unknown };

export function VoiceControls({
  agentId,
  sessionId,
  onTranscript,
  onTool,
  onLiveChange,
  onFinished,
  children,
}: {
  agentId: string;
  sessionId: string;
  onTranscript: (role: "user" | "assistant", text: string, key: string) => void;
  onTool: (signal: VoiceSignal) => void;
  onLiveChange: (live: boolean) => void;
  onFinished: (info: { elapsedMs: number; note?: string }) => void;
  children: (slot: VoiceSlot) => ReactNode;
}) {
  if (!agentId) {
    return <>{children({ live: false, button: <VoiceUnavailable />, bar: null })}</>;
  }
  return (
    <ConversationProvider agentId={agentId}>
      <LiveVoice
        sessionId={sessionId}
        onTranscript={onTranscript}
        onTool={onTool}
        onLiveChange={onLiveChange}
        onFinished={onFinished}
      >
        {children}
      </LiveVoice>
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
  sessionId,
  onTranscript,
  onTool,
  onLiveChange,
  onFinished,
  children,
}: {
  sessionId: string;
  onTranscript: (role: "user" | "assistant", text: string, key: string) => void;
  onTool: (signal: VoiceSignal) => void;
  onLiveChange: (live: boolean) => void;
  onFinished: (info: { elapsedMs: number; note?: string }) => void;
  children: (slot: VoiceSlot) => ReactNode;
}) {
  const [error, setError] = useState("");
  const [starting, setStarting] = useState(false);
  const [closed, setClosed] = useState(false);
  const onTranscriptRef = useRef(onTranscript);
  const onToolRef = useRef(onTool);
  const onFinishedRef = useRef(onFinished);
  const onLiveRef = useRef(onLiveChange);
  const sessionRef = useRef(sessionId);
  onTranscriptRef.current = onTranscript;
  onToolRef.current = onTool;
  onFinishedRef.current = onFinished;
  onLiveRef.current = onLiveChange;
  sessionRef.current = sessionId;

  const connectedOnce = useRef(false);
  const finished = useRef(false);
  const alive = useRef(true);
  const startedAt = useRef(0);
  const triedPlain = useRef(false);
  const routeArmed = useRef(false);
  const heardClose = useRef(false);
  const goodbye = useRef(false);
  const farewell = useRef(false);
  const modeRef = useRef<"speaking" | "listening">("listening");
  const maxTimer = useRef<number | null>(null);
  const soonTimer = useRef<number | null>(null);
  const sourceRef = useRef<EventSource | null>(null);
  const pollRef = useRef<number | null>(null);
  const reconnectRef = useRef<number | null>(null);
  const afterRef = useRef(0);

  function clearTimers() {
    if (maxTimer.current) window.clearTimeout(maxTimer.current);
    if (soonTimer.current) window.clearTimeout(soonTimer.current);
    maxTimer.current = null;
    soonTimer.current = null;
  }

  function closeBus() {
    if (reconnectRef.current) window.clearTimeout(reconnectRef.current);
    reconnectRef.current = null;
    const source = sourceRef.current;
    sourceRef.current = null;
    source?.close();
    if (pollRef.current) window.clearInterval(pollRef.current);
    pollRef.current = null;
  }

  function complete(note?: string) {
    if (!alive.current) return;
    setClosed(true);
    setStarting(false);
    clearTimers();
    closeBus();
    if (finished.current) return;
    finished.current = true;
    if (!connectedOnce.current) return;
    const elapsedMs = Math.max(0, Date.now() - startedAt.current);
    onFinishedRef.current({ elapsedMs, note });
  }

  const conversation = useConversation({
    onConnect: () => {
      connectedOnce.current = true;
      startedAt.current = Date.now();
      setError("");
      setStarting(false);
    },
    onDisconnect: (details) => {
      const note = details.reason === "error" ? details.message || "The call disconnected." : undefined;
      complete(note);
    },
    onMessage: (payload) => {
      const text = payload.message?.trim() ?? "";
      if (!text) return;
      const role = payload.role === "user" || payload.source === "user" ? "user" : "assistant";
      const key = payload.response_id || `${role}-${payload.event_id ?? text}`;
      onTranscriptRef.current(role, text, key);
      if (role === "user" && isGoodbye(text)) {
        goodbye.current = true;
        if (maxTimer.current) window.clearTimeout(maxTimer.current);
        maxTimer.current = window.setTimeout(() => hangUp(), GOODBYE_MAX_MS);
      }
      if (role === "assistant" && routeArmed.current) {
        heardClose.current = true;
        if (modeRef.current !== "speaking") soon(AFTER_SUMMARY_MS);
      }
    },
    onAgentToolRequest: (props) => {
      if (!isDeskTool(props.tool_name)) return;
      deliver({ kind: "running", id: props.tool_call_id || props.tool_name, name: props.tool_name });
    },
    onAgentToolResponse: (props) => {
      if (!isDeskTool(props.tool_name)) return;
      const full =
        "full_tool_result" in props && typeof props.full_tool_result === "string" ? props.full_tool_result : undefined;
      deliver({
        kind: "result",
        id: props.tool_call_id || props.tool_name,
        name: props.tool_name,
        output: full,
        isError: Boolean(props.is_error),
      });
    },
    onError: (message: string) => {
      const text = message || "The voice call failed.";
      if (!connectedOnce.current && !triedPlain.current && /variable/i.test(text)) {
        triedPlain.current = true;
        startRef.current({ userId: sessionRef.current.slice(0, 80) });
        return;
      }
      setError(text);
      setStarting(false);
    },
  });

  const endRef = useRef(conversation.endSession);
  const startRef = useRef(conversation.startSession);
  const hangUpRef = useRef<() => void>(() => {});
  endRef.current = conversation.endSession;
  startRef.current = conversation.startSession;
  modeRef.current = conversation.mode;

  function hangUp() {
    clearTimers();
    try {
      endRef.current();
    } catch {
      // The call was already closed.
    }
    window.setTimeout(() => complete(), 700);
  }
  hangUpRef.current = hangUp;

  function soon(ms: number) {
    if (soonTimer.current) window.clearTimeout(soonTimer.current);
    soonTimer.current = window.setTimeout(() => hangUp(), ms);
  }

  function armRouteClose() {
    if (routeArmed.current) return;
    routeArmed.current = true;
    if (modeRef.current === "speaking") heardClose.current = true;
    if (maxTimer.current) window.clearTimeout(maxTimer.current);
    maxTimer.current = window.setTimeout(() => hangUp(), ROUTE_GRACE_MS);
  }

  function deliver(signal: VoiceSignal) {
    if (signal.kind === "result" && routeClaimReady(signal.name, signal.output)) armRouteClose();
    onToolRef.current(signal);
  }

  function openBus(token: string) {
    closeBus();
    afterRef.current = 0;
    const apply = (event: BusEvent) => {
      if (!event.tool || !isDeskTool(event.tool)) return;
      if (typeof event.seq === "number") afterRef.current = Math.max(afterRef.current, event.seq);
      deliver({
        kind: "result",
        id: `bus:${event.id ?? event.seq ?? event.tool}`,
        name: event.tool,
        output: event.output,
      });
    };
    const poll = async () => {
      try {
        const response = await fetch(`/api/voice/events?token=${encodeURIComponent(token)}&after=${afterRef.current}`, {
          cache: "no-store",
        });
        if (!response.ok) return;
        const body = (await response.json()) as { events?: BusEvent[] };
        for (const event of body.events ?? []) apply(event);
      } catch {
        // The next poll retries.
      }
    };
    const openStream = () => {
      const source = new EventSource(
        `/api/voice/events?token=${encodeURIComponent(token)}&stream=1&after=${afterRef.current}`,
      );
      source.onmessage = (message) => {
        try {
          apply(JSON.parse(message.data) as BusEvent);
        } catch {
          // Comment heartbeats are not messages.
        }
      };
      source.onerror = () => {
        if (sourceRef.current !== source) return;
        sourceRef.current = null;
        source.close();
        if (!alive.current || finished.current) return;
        reconnectRef.current = window.setTimeout(() => {
          reconnectRef.current = null;
          if (!alive.current || finished.current || sourceRef.current) return;
          sourceRef.current = openStream();
        }, 750);
      };
      return source;
    };
    void poll();
    pollRef.current = window.setInterval(() => void poll(), 800);
    sourceRef.current = openStream();
  }

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      clearTimers();
      closeBus();
      try {
        endRef.current();
      } catch {
        // The call was already closed.
      }
    };
  }, []);

  useEffect(() => {
    const mode = conversation.mode;
    if (mode === "speaking" && (routeArmed.current || goodbye.current)) {
      if (routeArmed.current) heardClose.current = true;
      if (goodbye.current) farewell.current = true;
      if (soonTimer.current) window.clearTimeout(soonTimer.current);
      soonTimer.current = null;
    }
    if (!connectedOnce.current || closed) return;
    const wait = routeArmed.current && heardClose.current && mode !== "speaking"
      ? AFTER_SUMMARY_MS
      : goodbye.current && farewell.current && mode !== "speaking"
        ? AFTER_FAREWELL_MS
        : 0;
    if (!wait) return;
    if (soonTimer.current) window.clearTimeout(soonTimer.current);
    soonTimer.current = window.setTimeout(() => hangUpRef.current(), wait);
  }, [conversation.mode, closed]);

  const sdkLive = conversation.status === "connecting" || conversation.status === "connected";
  const live = !closed && (sdkLive || starting);

  useEffect(() => {
    onLiveRef.current(live);
    return () => {
      if (live) onLiveRef.current(false);
    };
  }, [live]);

  async function begin() {
    setError("");
    setClosed(false);
    setStarting(true);
    finished.current = false;
    connectedOnce.current = false;
    triedPlain.current = false;
    routeArmed.current = false;
    heardClose.current = false;
    goodbye.current = false;
    farewell.current = false;
    clearTimers();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((track) => track.stop());
      let token = "";
      try {
        const response = await fetch("/api/voice/session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ session_id: sessionRef.current }),
        });
        if (response.ok) {
          const body = (await response.json()) as { token?: unknown };
          if (typeof body.token === "string") token = body.token;
        }
      } catch {
        // The call can still start. The desk then depends on client tool events.
      }
      if (token) openBus(token);
      const dynamicVariables: Record<string, string> = { session_id: sessionRef.current };
      if (token) dynamicVariables.voice_session_token = token;
      startRef.current({
        userId: sessionRef.current.slice(0, 80),
        dynamicVariables,
      });
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Microphone permission is required.";
      setError(message);
      setStarting(false);
      closeBus();
    }
  }

  const phase =
    conversation.status === "connecting" || starting
      ? "connecting"
      : conversation.status === "disconnected" && error
        ? "error"
        : conversation.isMuted
          ? "muted"
          : conversation.mode === "speaking"
            ? "speaking"
            : conversation.status === "connected"
              ? "listening"
              : "idle";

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

  const bar = live ? (
    <div className="flex items-center gap-3 px-3 py-3 sm:px-4" role="status" aria-live="polite">
      <span
        className={cn(
          "glass-inset grid size-10 shrink-0 place-items-center rounded-full text-accent",
          phase === "listening" && "mic-pulse",
          phase === "speaking" && "mic-pulse-speak text-emerald-200",
          phase === "connecting" && "mic-pulse",
          phase === "muted" && "text-zinc-400",
        )}
      >
        {phase === "muted" ? <MicOff className="size-4" /> : <Mic className="size-4" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm text-ink">{label}</span>
        <span className={cn("block truncate text-[12px]", error ? "text-rose-200" : "text-muted")}>
          {error || "The notice updates on the right as we go."}
        </span>
      </span>
      {conversation.status === "connected" ? (
        <button
          type="button"
          className="rounded-full px-3 py-1.5 text-[13px] text-muted hover:bg-white/5 hover:text-ink"
          aria-pressed={conversation.isMuted}
          onClick={() => conversation.setMuted(!conversation.isMuted)}
        >
          {conversation.isMuted ? "Unmute" : "Mute"}
        </button>
      ) : null}
      <button
        type="button"
        className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] text-rose-200 hover:bg-white/5"
        onClick={() => hangUp()}
      >
        <PhoneOff className="size-3.5" />
        End
      </button>
    </div>
  ) : null;

  const button = (
    <span className="relative inline-flex items-center">
      {error && !live ? (
        <span className="glass absolute bottom-full left-0 z-10 mb-2 w-max max-w-[240px] rounded-xl px-2.5 py-1.5 text-[12px] text-rose-200">
          {error}
        </span>
      ) : null}
      <button
        type="button"
        className="inline-flex h-9 items-center gap-2 rounded-full px-2.5 text-[13px] text-muted hover:bg-white/5 hover:text-ink"
        aria-label="Start voice call"
        onClick={() => void begin()}
      >
        <Mic className="size-4" />
        Voice
      </button>
    </span>
  );

  return <>{children({ live, button, bar })}</>;
}
