"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Menu } from "lucide-react";
import { ClaimCard, IntakeStepper } from "./desk/ClaimPanel";
import { Composer } from "./desk/Composer";
import {
  SAMPLES,
  intakeSteps,
  sessionTitle,
  toolsFromClaim,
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
import { Transcript } from "./desk/Transcript";
import { VoiceDialog } from "./desk/VoiceDialog";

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
  const [freshIndex, setFreshIndex] = useState<number | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const requestGen = useRef(0);
  const timers = useRef<number[]>([]);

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
    return () => {
      active.forEach((id) => window.clearTimeout(id));
    };
  }, []);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setSidebarOpen(false);
        setVoiceOpen(false);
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
      turns,
      claim,
    });
    setSessions(next.filter((item) => item.policyNumber === profile.policyNumber));
  }, [phase, profile, sessionId, turns, claim]);

  useEffect(() => {
    if (phase === "in" && profile) document.title = `${profile.policyNumber} — Northline`;
    else document.title = "Northline — claims desk";
  }, [phase, profile]);

  function invalidateRequest() {
    requestGen.current += 1;
    setPending(false);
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
      setDraft("");
      setAttachment(null);
      setFreshIndex(null);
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
    setDraft("");
    setAttachment(null);
    setFreshIndex(null);
    setError("");
    setSidebarOpen(false);
    setPhase("out");
    pushToast({ tone: "ok", title: "Signed out" });
  }

  function newClaim() {
    if (pending) return;
    const id = crypto.randomUUID();
    window.sessionStorage.setItem("fnol_session_id", id);
    setSessionId(id);
    setTurns([]);
    setClaim(null);
    setDraft("");
    setAttachment(null);
    setError("");
    setFreshIndex(null);
    setSidebarOpen(false);
  }

  function openSession(id: string) {
    if (pending) return;
    const found = sessions.find((item) => item.id === id);
    if (!found) return;
    window.sessionStorage.setItem("fnol_session_id", found.id);
    setSessionId(found.id);
    setTurns(found.turns);
    setClaim(found.claim);
    setDraft("");
    setError("");
    setFreshIndex(null);
    setSidebarOpen(false);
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
    setError("");
    const history: ChatTurn[] = [
      ...turns,
      { role: "user", content, attachmentName: attachment?.name },
    ];
    setTurns(history);
    setDraft("");
    setPending(true);
    const gen = ++requestGen.current;
    const sentAttachment = attachment;
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          session_id: sessionId,
          messages: history.map(({ role, content: message }) => ({ role, content: message })),
          attachments: sentAttachment ? [sentAttachment] : undefined,
        }),
      });
      const body = await readJson(response);
      if (gen !== requestGen.current) return;
      const reply = typeof body.reply === "string" ? body.reply : "";
      if (!response.ok || !reply) {
        const message = typeof body.error === "string" ? body.error : "The desk could not take that message.";
        setError(message);
        pushToast({ tone: "err", title: "Message not sent", detail: message });
        return;
      }
      const nextClaim = body.claim && typeof body.claim === "object" ? (body.claim as PublicClaim) : null;
      const assistant: ChatTurn = {
        role: "assistant",
        content: reply,
        tools: nextClaim ? toolsFromClaim(nextClaim, profile.namedInsured) : undefined,
        claim: nextClaim ?? undefined,
      };
      setTurns([...history, assistant]);
      setFreshIndex(history.length);
      if (nextClaim) {
        setClaim(nextClaim);
        pushToast({ tone: "ok", title: "Notice filed", detail: nextClaim.id });
      }
      setAttachment(null);
      setFileKey((key) => key + 1);
    } catch {
      if (gen !== requestGen.current) return;
      const message = "The desk could not be reached.";
      setError(message);
      pushToast({ tone: "err", title: "Message not sent", detail: message });
    } finally {
      if (gen === requestGen.current) setPending(false);
    }
  }

  const shell = (
    <>
      <Toasts toasts={toasts} onDismiss={dismissToast} />
      <VoiceDialog open={voiceOpen} onClose={() => setVoiceOpen(false)} />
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

  const steps = intakeSteps(turns.some((turn) => turn.role === "user"), pending, Boolean(claim));
  const title = sessionTitle(turns);

  return (
    <div className="flex h-dvh overflow-hidden">
      {shell}
      <Sidebar
        open={sidebarOpen}
        profile={profile}
        sessions={sessions}
        activeId={sessionId}
        pending={pending}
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
            <p className="hidden items-center gap-2 text-[12px] text-muted sm:flex">
              <span className={`size-1.5 rounded-full ${pending ? "bg-accent" : "bg-emerald-300"}`} />
              {pending ? "Reading" : "Ready"}
            </p>
          </div>
          <div className="px-4 pb-3 xl:hidden">
            <IntakeStepper steps={steps} direction="row" />
          </div>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <Transcript
            profile={profile}
            turns={turns}
            pending={pending}
            freshIndex={freshIndex}
            onStarter={(text) => void send(text)}
          />
        </div>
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
          onVoice={() => setVoiceOpen(true)}
        />
      </section>
      <aside className="hidden w-[332px] shrink-0 flex-col border-l border-white/10 bg-sidebar xl:flex">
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
