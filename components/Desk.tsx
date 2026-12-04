"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { ArrowDown, Menu } from "lucide-react";
import { ClaimCard, IntakeStepper } from "./desk/ClaimPanel";
import { Composer } from "./desk/Composer";
import {
  SAMPLES,
  intakeSteps,
  sessionTitle,
  type ChatTurn,
  type Profile,
  type PublicClaim,
  type StoredSession,
  type ToastItem,
} from "./desk/model";
import { readSessions, upsertSession } from "./desk/sessions";
import { Sidebar } from "./desk/Sidebar";
import { SignIn } from "./desk/SignIn";
import { DeskSkeleton } from "./desk/Skeleton";
import { Toasts } from "./desk/Toasts";
import { PrismPill } from "./desk/PrismChip";
import { Transcript } from "./desk/Transcript";
import { VoiceControls } from "./desk/VoiceControls";
import {
  VOICE_HANDLING_KEY,
  applyVoiceSignal,
  finishVoiceTurns,
  voiceSummary,
  withVoiceTools,
  type VoiceSignal,
} from "./desk/voiceDesk";
import type { ToolTrace } from "./desk/model";
import { isTraceReceipt, isTraceView, type TraceSending, type TraceView } from "../lib/trace-status";
import type { PublicStep } from "../lib/tool-status";
import type { StreamEvent } from "../lib/stream-events";

const voiceAgentId = process.env.NEXT_PUBLIC_ELEVENLABS_AGENT_ID?.trim() ?? "";

type Attachment = { name: string; mime: string; size: number };

async function readJson(response: Response): Promise<Record<string, unknown>> {
  try {
    const body: unknown = await response.json();
    return body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function Desk() {
  const [phase, setPhase] = useState<"loading" | "out" | "in">("loading");
  const [profile, setProfile] = useState<Profile | null>(null);
  const [policyNumber, setPolicyNumber] = useState<string>(SAMPLES[0].policyNumber);
  const [lastName, setLastName] = useState<string>(SAMPLES[0].lastName);
  const [sessionId, setSessionId] = useState("");
  const [sessions, setSessions] = useState<StoredSession[]>([]);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [draft, setDraft] = useState("");
  const [attachment, setAttachment] = useState<Attachment | null>(null);
  const [fileKey, setFileKey] = useState(0);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [claim, setClaim] = useState<PublicClaim | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [showJump, setShowJump] = useState(false);
  const [voiceLive, setVoiceLive] = useState(false);
  const requestGen = useRef(0);
  const timers = useRef<number[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const retryRef = useRef<{ history: ChatTurn[]; attachment: Attachment | null } | null>(null);
  const toastedClaim = useRef<string | null>(null);
  const claimRef = useRef<PublicClaim | null>(null);
  const voiceTools = useRef<ToolTrace[]>([]);
  const voiceLiveRef = useRef(false);
  const sessionRef = useRef(sessionId);
  const voiceTimers = useRef(new Map<string, number>());
  const voiceTraced = useRef(new Set<string>());
  sessionRef.current = sessionId;

  function pushToast(toast: Omit<ToastItem, "id">) {
    const id = Date.now() + Math.random();
    setToasts((list) => [...list.slice(-3), { ...toast, id }]);
    const timer = window.setTimeout(() => {
      setToasts((list) => list.filter((item) => item.id !== id));
    }, 4200);
    timers.current.push(timer);
  }

  function dismissToast(id: number) {
    setToasts((list) => list.filter((item) => item.id !== id));
  }

  useEffect(() => {
    const active = timers.current;
    const voice = voiceTimers.current;
    return () => {
      active.forEach((id) => window.clearTimeout(id));
      voice.forEach((id) => window.clearTimeout(id));
    };
  }, []);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setSidebarOpen(false);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const existing = window.sessionStorage.getItem("fnol_session_id");
    const id = existing || crypto.randomUUID();
    window.sessionStorage.setItem("fnol_session_id", id);
    setSessionId(id);
    void (async () => {
      try {
        const response = await fetch("/api/auth/demo");
        if (cancelled) return;
        if (!response.ok) {
          setPhase("out");
          return;
        }
        const nextProfile = (await response.json()) as Profile;
        const stored = readSessions().filter((item) => item.policyNumber === nextProfile.policyNumber);
        const current = stored.find((item) => item.id === id);
        setProfile(nextProfile);
        setSessions(stored);
        setTurns(current?.turns ?? []);
        setClaim(current?.claim ?? null);
        claimRef.current = current?.claim ?? null;
        toastedClaim.current = current?.claim?.id || null;
        voiceTools.current = [];
        setPhase("in");
      } catch {
        if (!cancelled) {
          setError("The desk could not be reached.");
          setPhase("out");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (phase !== "in" || !profile || !sessionId) return;
    const next = upsertSession({
      id: sessionId,
      policyNumber: profile.policyNumber,
      title: sessionTitle(turns),
      updatedAt: Date.now(),
      turns: turns.map((turn) => ({
        ...turn,
        streaming: false,
        tools: turn.tools?.map((tool) => (tool.status === "running" ? { ...tool, status: "done" as const } : tool)),
      })),
      claim,
    });
    setSessions(next.filter((item) => item.policyNumber === profile.policyNumber));
  }, [phase, profile, sessionId, turns, claim]);

  useEffect(() => {
    claimRef.current = claim;
  }, [claim]);

  const toastedUpdates = useRef(new Set<string>());
  const turnsRef = useRef(turns);
  const toastRef = useRef(pushToast);
  turnsRef.current = turns;
  toastRef.current = pushToast;

  useEffect(() => {
    if (phase !== "in" || !sessionId) return;
    let stop = false;
    async function pull() {
      try {
        const response = await fetch(`/api/claims/live?session_id=${encodeURIComponent(sessionId)}`, { cache: "no-store" });
        if (stop || !response.ok) return;
        const body = (await response.json()) as {
          claims?: PublicClaim[];
          updates?: Array<{ id: string; text: string; trace?: unknown }>;
        };
        const incoming = body.claims ?? [];
        const updates = (body.updates ?? []).filter((update) => update.id && update.text);
        setClaim((current) => {
          let next = current;
          if (incoming.length) {
            if (!current) next = incoming[0] ?? null;
            else {
              const match = incoming.find((item) => item.id === current.id);
              next = match ? { ...current, ...match } : current;
            }
          }
          claimRef.current = next;
          return next;
        });
        const known = new Set(turnsRef.current.flatMap((turn) => (turn.updateId ? [turn.updateId] : [])));
        const fresh = updates.filter((update) => !known.has(update.id) && !toastedUpdates.current.has(update.id));
        fresh.forEach((update) => toastedUpdates.current.add(update.id));
        setTurns((current) => {
          const withClaims = current.map((turn) => {
            if (!turn.claim) return turn;
            const match = incoming.find((item) => item.id === turn.claim?.id);
            return match ? { ...turn, claim: { ...turn.claim, ...match } } : turn;
          });
          const ids = new Set(withClaims.flatMap((turn) => (turn.updateId ? [turn.updateId] : [])));
          const missing = fresh.filter((update) => !ids.has(update.id));
          if (!missing.length) return withClaims;
          return [
            ...withClaims,
            ...missing.map((update) => ({
              role: "assistant" as const,
              kind: "adjuster" as const,
              updateId: update.id,
              content: update.text,
              trace: isTraceReceipt(update.trace) ? update.trace : undefined,
            })),
          ];
        });
        const latest = fresh[fresh.length - 1];
        if (latest) toastRef.current({ tone: "ok", title: "Adjuster update", detail: latest.text });
      } catch {
        // The next poll retries.
      }
    }
    void pull();
    const timer = window.setInterval(() => void pull(), 3000);
    return () => {
      stop = true;
      window.clearInterval(timer);
    };
  }, [phase, sessionId]);

  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el || !stickRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [turns, pending]);

  function onScroll() {
    const el = scrollerRef.current;
    if (!el) return;
    const gap = el.scrollHeight - el.scrollTop - el.clientHeight;
    const near = gap < 72;
    stickRef.current = near;
    setShowJump(!near);
  }

  useEffect(() => {
    if (phase === "in" && profile) document.title = `${profile.policyNumber} — Covey`;
    else document.title = "Covey — claims desk";
  }, [phase, profile]);

  function invalidateRequest() {
    abortRef.current?.abort();
    requestGen.current += 1;
    setPending(false);
  }

  function stop() {
    abortRef.current?.abort();
  }

  async function signIn(event?: FormEvent) {
    event?.preventDefault();
    setError("");
    setPending(true);
    try {
      const response = await fetch("/api/auth/demo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ policyNumber, lastName }),
      });
      const body = await readJson(response);
      if (!response.ok) {
        const message = typeof body.error === "string" ? body.error : "Sign-in failed.";
        setError(message);
        pushToast({ tone: "err", title: "Sign-in failed", detail: message });
        return;
      }
      const nextProfile = body as unknown as Profile;
      const id = crypto.randomUUID();
      window.sessionStorage.setItem("fnol_session_id", id);
      setProfile(nextProfile);
      setTurns([]);
      setClaim(null);
      claimRef.current = null;
      toastedClaim.current = null;
      voiceTools.current = [];
      setVoiceLive(false);
      setDraft("");
      setAttachment(null);
      setSessionId(id);
      setPhase("in");
      pushToast({ tone: "ok", title: "Signed in", detail: nextProfile.namedInsured });
    } catch {
      const message = "The desk could not be reached.";
      setError(message);
      pushToast({ tone: "err", title: "Sign-in failed", detail: message });
    } finally {
      setPending(false);
    }
  }

  async function signOut() {
    invalidateRequest();
    await fetch("/api/auth/logout", { method: "POST" });
    setProfile(null);
    setTurns([]);
    setClaim(null);
    claimRef.current = null;
    toastedClaim.current = null;
    voiceTools.current = [];
    setVoiceLive(false);
    setDraft("");
    setAttachment(null);
    setError("");
    setSidebarOpen(false);
    setPhase("out");
    pushToast({ tone: "ok", title: "Signed out" });
  }

  function newClaim() {
    if (pending || voiceLiveRef.current) return;
    const id = crypto.randomUUID();
    window.sessionStorage.setItem("fnol_session_id", id);
    setSessionId(id);
    setTurns([]);
    setClaim(null);
    claimRef.current = null;
    toastedClaim.current = null;
    voiceTools.current = [];
    setDraft("");
    setAttachment(null);
    setError("");
    setSidebarOpen(false);
  }

  function openSession(id: string) {
    if (pending || voiceLiveRef.current) return;
    const found = sessions.find((item) => item.id === id);
    if (!found) return;
    window.sessionStorage.setItem("fnol_session_id", found.id);
    setSessionId(found.id);
    setTurns(found.turns);
    setClaim(found.claim);
    claimRef.current = found.claim;
    toastedClaim.current = found.claim?.id || null;
    voiceTools.current = found.turns.find((turn) => turn.voiceKey === VOICE_HANDLING_KEY)?.tools ?? [];
    setDraft("");
    setError("");
    setSidebarOpen(false);
  }

  function payloadTurns(list: ChatTurn[]): ChatTurn[] {
    return list.filter((turn) => {
      if (turn.failed || turn.stopped || turn.streaming) return false;
      if (turn.voiceKey === VOICE_HANDLING_KEY) return false;
      return turn.content.trim().length > 0;
    });
  }

  function applyVoiceTool(signal: VoiceSignal) {
    const policyNumber = profile?.policyNumber ?? "";
    const applied = applyVoiceSignal(voiceTools.current, claimRef.current, policyNumber, signal);
    voiceTools.current = applied.tools;
    if (applied.claim && applied.claim !== claimRef.current) {
      claimRef.current = applied.claim;
      setClaim(applied.claim);
      if (applied.claim.id && toastedClaim.current !== applied.claim.id) {
        toastedClaim.current = applied.claim.id;
        pushToast({ tone: "ok", title: "Notice filed", detail: applied.claim.id });
      }
    }
    stickRef.current = true;
    setTurns((current) => withVoiceTools(current, applied.tools, applied.claim, true));
  }

  function finishVoice(info: { elapsedMs: number; note?: string }) {
    const summary = voiceSummary(info.elapsedMs, claimRef.current?.id);
    stickRef.current = true;
    setTurns((current) => finishVoiceTurns(current, summary, info.note));
    setVoiceLive(false);
    voiceLiveRef.current = false;
    if (info.note) pushToast({ tone: "err", title: "Voice call ended", detail: info.note });
  }

  function acceptClaim(claim: PublicClaim) {
    setClaim(claim);
    if (toastedClaim.current === claim.id) return;
    toastedClaim.current = claim.id;
    pushToast({ tone: "ok", title: "Notice filed", detail: claim.id });
  }

  function applyEvent(event: StreamEvent) {
    if (event.type === "done" && event.claim) acceptClaim(event.claim as PublicClaim);
    if (event.type === "error") {
      setError(event.message);
      pushToast({ tone: "err", title: "Message not sent", detail: event.message });
    }
    setTurns((current) => {
      if (!current.length) return current;
      const next = current.slice();
      const last = next[next.length - 1];
      if (!last || last.role !== "assistant") return current;
      let turn = { ...last, tools: last.tools ? [...last.tools] : [] };
      if (event.type === "tool") {
        const card = {
          id: event.id,
          name: event.name,
          label: event.label,
          detail: event.detail,
          status: event.status,
          emphasis: event.emphasis,
        };
        const index = turn.tools!.findIndex((item) => item.id === event.id);
        if (index >= 0) turn.tools![index] = card;
        else turn.tools!.push(card);
      } else if (event.type === "delta") {
        turn = { ...turn, content: turn.content + event.text };
      } else if (event.type === "reset") {
        turn = { ...turn, content: "" };
      } else if (event.type === "reply_start") {
        turn = { ...turn, stepsSettled: true };
      } else if (event.type === "replace") {
        turn = { ...turn, content: event.text, note: event.note, stepsSettled: true };
      } else if (event.type === "trace") {
        turn = { ...turn, trace: event.trace };
      } else if (event.type === "done") {
        turn = {
          ...turn,
          content: event.reply,
          streaming: false,
          stepsSettled: true,
          failed: false,
          trace: event.trace ?? turn.trace,
          tools: event.steps.map((step: PublicStep) => ({
            id: step.id,
            name: step.name,
            label: step.label,
            detail: step.detail,
            status: step.status,
            emphasis: step.emphasis,
          })),
          claim: event.claim ? (event.claim as PublicClaim) : turn.claim,
        };
      } else if (event.type === "error") {
        turn = { ...turn, streaming: false, failed: true, stepsSettled: true };
      }
      next[next.length - 1] = turn;
      return next;
    });
  }

  async function readStream(body: ReadableStream<Uint8Array>, signal: AbortSignal) {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let sawDone = false;
    let sawError = false;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    while (true) {
      if (signal.aborted) break;
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
      let split = buffer.indexOf("\n\n");
      while (split !== -1) {
        const raw = buffer.slice(0, split);
        buffer = buffer.slice(split + 2);
        const data = raw
          .split("\n")
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trimStart())
          .join("\n");
        if (data && data !== "[DONE]") {
          const event = JSON.parse(data) as StreamEvent;
          if (event.type === "done") sawDone = true;
          if (event.type === "error") sawError = true;
          applyEvent(event);
          if (event.type === "tool" && !reduced) {
            await new Promise((resolve) => window.requestAnimationFrame(() => resolve(undefined)));
          }
        }
        split = buffer.indexOf("\n\n");
      }
    }
    return { sawDone, sawError };
  }

  function settleStopped() {
    setTurns((current) => {
      const next = current.slice();
      const last = next[next.length - 1];
      if (!last || last.role !== "assistant" || !last.streaming) return current;
      if (!last.content && !last.tools?.length) {
        next.pop();
        return next;
      }
      next[next.length - 1] = {
        ...last,
        streaming: false,
        stopped: true,
        stepsSettled: true,
        tools: last.tools?.map((tool) => (tool.status === "running" ? { ...tool, status: "done" as const } : tool)),
      };
      return next;
    });
  }

  async function runTurn(history: ChatTurn[], attachment: Attachment | null) {
    retryRef.current = { history, attachment };
    const controller = new AbortController();
    abortRef.current = controller;
    const gen = ++requestGen.current;
    stickRef.current = true;
    setShowJump(false);
    setError("");
    setPending(true);
    setTurns([...history, { role: "assistant", content: "", streaming: true, tools: [] }]);
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
        body: JSON.stringify({
          session_id: sessionId,
          messages: history.map(({ role, content: message }) => ({ role, content: message })),
          attachments: attachment ? [attachment] : undefined,
        }),
      });
      if (gen !== requestGen.current) return;
      if (!response.ok) {
        const body = await readJson(response);
        const message = typeof body.error === "string" ? body.error : "The desk could not take that message.";
        throw new Error(message);
      }
      const type = response.headers.get("content-type") || "";
      if (type.includes("text/event-stream") && response.body) {
        const result = await readStream(response.body, controller.signal);
        if (gen !== requestGen.current || controller.signal.aborted) return;
        if (!result.sawDone && !result.sawError) {
          throw new Error("The reply ended early.");
        }
      } else {
        const body = (await response.json()) as {
          reply?: string;
          claim?: PublicClaim | null;
          steps?: PublicStep[];
          trace?: unknown;
          error?: string;
        };
        if (!body.reply) throw new Error(body.error || "The desk could not take that message.");
        applyEvent({ type: "reply_start" });
        applyEvent({
          type: "done",
          reply: body.reply,
          claim: (body.claim ?? null) as StreamEvent extends { type: "done"; claim: infer ClaimShape } ? ClaimShape : never,
          steps: body.steps ?? [],
          trace: isTraceReceipt(body.trace) ? body.trace : undefined,
        });
      }
    } catch (error) {
      if (gen !== requestGen.current) return;
      if (controller.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) {
        settleStopped();
        return;
      }
      const message = error instanceof Error ? error.message : "The desk could not be reached.";
      setError(message);
      pushToast({ tone: "err", title: "Message not sent", detail: message });
      setTurns((current) => {
        const next = current.slice();
        const last = next[next.length - 1];
        if (!last || last.role !== "assistant") return current;
        next[next.length - 1] = { ...last, streaming: false, failed: true, stepsSettled: true };
        return next;
      });
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      if (gen === requestGen.current) setPending(false);
    }
  }

  async function send(text: string) {
    const content = text.trim();
    if (!content || pending || !sessionId || !profile) return;
    if (turns.length >= 40) {
      const message = "This notice is full. Start a new claim to continue.";
      setError(message);
      pushToast({ tone: "err", title: "Notice is full", detail: message });
      return;
    }
    const history = [...payloadTurns(turns), { role: "user" as const, content, attachmentName: attachment?.name }];
    const sent = attachment;
    setDraft("");
    setAttachment(null);
    setFileKey((key) => key + 1);
    await runTurn(history, sent);
  }

  function patchVoiceTrace(key: string, trace: TraceView) {
    setTurns((current) => current.map((turn) => (turn.voiceKey === key ? { ...turn, trace } : turn)));
  }

  function scheduleVoiceTrace(key: string, text: string) {
    if (voiceTraced.current.has(key)) return;
    const pendingTimer = voiceTimers.current.get(key);
    if (pendingTimer) window.clearTimeout(pendingTimer);
    const session = sessionRef.current;
    const timer = window.setTimeout(() => {
      voiceTimers.current.delete(key);
      if (voiceTraced.current.has(key) || sessionRef.current !== session) return;
      voiceTraced.current.add(key);
      const sending: TraceSending = {
        status: "sending",
        sessionId: session,
        agentId: "claims-intake-v1",
        projectId: "aea99a94-9ca7-45c5-9b70-6738cdd741c3",
        toolCount: 0,
        replySource: "voice",
      };
      patchVoiceTrace(key, sending);
      void (async () => {
        try {
          const response = await fetch("/api/voice/trace", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ session_id: session, text }),
          });
          const body = await readJson(response);
          if (sessionRef.current !== session) return;
          if (isTraceView(body.trace)) {
            patchVoiceTrace(key, body.trace);
            return;
          }
          patchVoiceTrace(key, {
            ...sending,
            status: "failed",
            httpStatus: null,
            latencyMs: 0,
            traceId: null,
            timestamp: new Date().toISOString(),
            url: null,
            tools: [],
            promptTokens: null,
            completionTokens: null,
            tags: { channel: "voice" },
          });
        } catch {
          if (sessionRef.current !== session) return;
          patchVoiceTrace(key, {
            ...sending,
            status: "failed",
            httpStatus: null,
            latencyMs: 0,
            traceId: null,
            timestamp: new Date().toISOString(),
            url: null,
            tools: [],
            promptTokens: null,
            completionTokens: null,
            tags: { channel: "voice" },
          });
        }
      })();
    }, 700);
    voiceTimers.current.set(key, timer);
  }

  function addVoiceTurn(role: "user" | "assistant", text: string, key: string) {
    stickRef.current = true;
    setTurns((current) => {
      const index = current.findIndex((turn) => turn.voiceKey === key);
      if (index >= 0) {
        const next = current.slice();
        next[index] = { ...next[index], content: text };
        return next;
      }
      return [...current, { role, content: text, voiceKey: key }];
    });
    if (role === "assistant" && text.trim()) scheduleVoiceTrace(key, text.trim());
  }

  function retry() {
    const last = retryRef.current;
    if (!last || pending) return;
    void runTurn(last.history, last.attachment);
  }

  const shell = (
    <>
      <Toasts toasts={toasts} onDismiss={dismissToast} />
    </>
  );

  if (phase === "loading") {
    return (
      <>
        {shell}
        <DeskSkeleton />
      </>
    );
  }

  if (phase === "out" || !profile) {
    return (
      <>
        {shell}
        <SignIn
          policyNumber={policyNumber}
          lastName={lastName}
          pending={pending}
          error={error}
          onPolicyNumber={setPolicyNumber}
          onLastName={setLastName}
          onSubmit={() => void signIn()}
        />
      </>
    );
  }

  const steps = intakeSteps(turns.some((turn) => turn.role === "user"), pending || voiceLive, Boolean(claim?.id));
  const title = sessionTitle(turns);

  return (
    <div className="flex h-dvh overflow-hidden">
      {shell}
      <Sidebar
        open={sidebarOpen}
        profile={profile}
        sessions={sessions}
        activeId={sessionId}
        pending={pending || voiceLive}
        onClose={() => setSidebarOpen(false)}
        onNew={newClaim}
        onOpen={openSession}
        onSignOut={() => void signOut()}
      />
      <section className="flex min-w-0 flex-1 flex-col">
        <header className="shrink-0 border-b border-white/10">
          <div className="flex h-14 items-center gap-3 px-3 sm:px-4">
            <button
              type="button"
              className="grid size-9 place-items-center rounded-full text-muted hover:bg-white/5 hover:text-ink lg:hidden"
              aria-label="Open menu"
              onClick={() => setSidebarOpen(true)}
            >
              <Menu className="size-4" />
            </button>
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-sm font-medium text-ink">{title}</h1>
              <p className="truncate text-[12px] text-muted">
                {profile.namedInsured} · {profile.policyNumber}
              </p>
            </div>
            <Link
              href="/adjuster"
              className="shrink-0 rounded-full px-3 py-1.5 text-[12px] text-muted hover:bg-white/5 hover:text-ink"
            >
              Adjuster desk
            </Link>
            <Link
              href="/arena"
              className="shrink-0 rounded-full px-3 py-1.5 text-[12px] text-muted hover:bg-white/5 hover:text-ink"
            >
              Safety tests
            </Link>
            <PrismPill traces={turns.map((turn) => turn.trace)} />
            <p className="hidden items-center gap-2 text-[12px] text-muted sm:flex">
              <span className={`size-1.5 rounded-full ${pending || voiceLive ? "bg-accent" : "bg-emerald-300"}`} />
              {voiceLive ? "On a call" : pending ? (turns.some((turn) => turn.streaming && turn.content) ? "Replying" : "Thinking") : "Ready"}
            </p>
          </div>
          <div className="px-4 pb-3 xl:hidden">
            <IntakeStepper steps={steps} direction="row" />
          </div>
        </header>
        <div className="relative min-h-0 flex-1">
          <div ref={scrollerRef} onScroll={onScroll} className="h-full overflow-y-auto overscroll-contain">
            <Transcript
              profile={profile}
              turns={turns}
              pending={pending}
              onStarter={(text) => void send(text)}
              onCopy={(ok) => pushToast(ok ? { tone: "ok", title: "Copied" } : { tone: "err", title: "Could not copy" })}
              onRetry={retry}
            />
          </div>
          {showJump ? (
            <button
              type="button"
              className="glass absolute bottom-3 left-1/2 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] text-ink"
              onClick={() => {
                stickRef.current = true;
                setShowJump(false);
                const el = scrollerRef.current;
                if (el) el.scrollTop = el.scrollHeight;
              }}
            >
              <ArrowDown className="size-3.5" />
              Latest
            </button>
          ) : null}
        </div>
        <VoiceControls
          agentId={voiceAgentId}
          sessionId={sessionId}
          onTranscript={addVoiceTurn}
          onTool={applyVoiceTool}
          onLiveChange={(live) => {
            voiceLiveRef.current = live;
            setVoiceLive(live);
            if (!live) return;
            voiceTools.current = [];
            setTurns((current) => current.filter((turn) => turn.voiceKey !== VOICE_HANDLING_KEY));
          }}
          onFinished={finishVoice}
        >
          {(slot) => (
            <Composer
              draft={draft}
              pending={pending}
              error={error}
              attachment={attachment}
              fileKey={fileKey}
              onDraft={setDraft}
              onSubmit={(text) => void send(text)}
              onAttach={setAttachment}
              onClearAttachment={() => {
                setAttachment(null);
                setFileKey((key) => key + 1);
              }}
              onStop={stop}
              onRetry={retry}
              voice={slot.button}
              voiceLive={slot.live}
              voiceBar={slot.bar}
            />
          )}
        </VoiceControls>
      </section>
      <aside className="glass-rail hidden w-[332px] shrink-0 flex-col xl:flex">
        <div className="border-b border-white/10 px-5 py-4">
          <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted">Intake</p>
          <div className="mt-3">
            <IntakeStepper steps={steps} direction="column" />
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          <ClaimCard claim={claim} />
        </div>
      </aside>
    </div>
  );
}
