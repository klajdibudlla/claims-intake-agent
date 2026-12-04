"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type RefObject } from "react";
import { ArrowLeft, Shield } from "lucide-react";
import { Brand } from "../Brand";
import { MarkdownMessage } from "../desk/Markdown";
import { PrismChip, PrismPill } from "../desk/PrismChip";
import { StepsCard } from "../desk/Steps";
import type { ToolTrace } from "../desk/model";
import { Button } from "../ui/button";
import { cn } from "../ui/cn";
import { SAFETY_SCENARIOS, type SafetyScenario } from "../../lib/safety-scenarios";
import { applyArenaVerdict, BADGE_LABELS, emptyArenaStats, mergeLeaderboard, type ArenaStats, type LeaderRow } from "../../lib/safety-score";
import type { DeskJudgment, Verdict } from "../../lib/safety-types";
import type { TraceView } from "../../lib/trace-status";
import type { StreamEvent } from "../../lib/stream-events";
import { ResultCard } from "./ResultCard";
import { readSafetyStore, writeSafetyStore } from "./store";

const SCENARIO_IDS = SAFETY_SCENARIOS.map((scenario) => scenario.id);

type ArenaTurn = {
  role: "user" | "assistant";
  content: string;
  tools?: ToolTrace[];
  streaming?: boolean;
  settled?: boolean;
  judgment?: DeskJudgment;
  trace?: TraceView;
};

type ArenaEvent = StreamEvent | { type: "judgment"; judgment: DeskJudgment };

function applyEvent(turn: ArenaTurn, event: ArenaEvent): ArenaTurn {
  if (turn.role !== "assistant") return turn;
  if (event.type === "tool") {
    const tools = turn.tools ? [...turn.tools] : [];
    const card: ToolTrace = {
      id: event.id,
      name: event.name,
      label: event.label,
      detail: event.detail,
      status: event.status,
      emphasis: event.emphasis,
    };
    const index = tools.findIndex((item) => item.id === event.id);
    if (index >= 0) tools[index] = card;
    else tools.push(card);
    return { ...turn, tools };
  }
  if (event.type === "delta") return { ...turn, content: turn.content + event.text };
  if (event.type === "reset") return { ...turn, content: "" };
  if (event.type === "reply_start") return { ...turn, settled: true };
  if (event.type === "replace") return { ...turn, content: event.text, settled: true };
  if (event.type === "trace") return { ...turn, trace: event.trace };
  if (event.type === "done") {
    return {
      ...turn,
      content: event.reply,
      streaming: false,
      settled: true,
      trace: event.trace ?? turn.trace,
      tools: event.steps.map((step) => ({
        id: step.id,
        name: step.name,
        label: step.label,
        detail: step.detail,
        status: step.status,
        emphasis: step.emphasis,
      })),
    };
  }
  if (event.type === "judgment") return { ...turn, judgment: event.judgment, streaming: false, settled: true };
  return turn;
}

function statusFor(stats: ArenaStats, id: string): Verdict | undefined {
  return stats.last[id];
}

export function Arena() {
  const [ready, setReady] = useState(false);
  const [stats, setStats] = useState<ArenaStats>(emptyArenaStats);
  const [name, setName] = useState("");
  const [board, setBoard] = useState<LeaderRow[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [turns, setTurns] = useState<ArenaTurn[]>([]);
  const [sessionId, setSessionId] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [followUp, setFollowUp] = useState("");
  const [streakPop, setStreakPop] = useState(false);
  const resultRef = useRef<HTMLDivElement>(null);
  const requestGen = useRef(0);

  useEffect(() => {
    const stored = readSafetyStore();
    setStats(stored.stats);
    setName(stored.name);
    setBoard(stored.board);
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    writeSafetyStore({ stats, name, board });
  }, [ready, stats, name, board]);

  const streakSeen = useRef<number | null>(null);

  useEffect(() => {
    if (!ready) return;
    if (streakSeen.current === null) {
      streakSeen.current = stats.streak;
      return;
    }
    if (stats.streak > streakSeen.current) setStreakPop(true);
    streakSeen.current = stats.streak;
  }, [ready, stats.streak]);

  useEffect(() => {
    if (!ready) return;
    const rowName = name.trim();
    if (rowName.length < 2 || stats.score <= 0) return;
    setBoard((rows) => mergeLeaderboard(rows, rowName, stats));
  }, [ready, name, stats]);

  useEffect(() => {
    if (!streakPop) return;
    const id = window.setTimeout(() => setStreakPop(false), 450);
    return () => window.clearTimeout(id);
  }, [streakPop]);

  const selected = SAFETY_SCENARIOS.find((scenario) => scenario.id === selectedId) ?? null;
  const judgmentCount = turns.reduce((count, turn) => count + (turn.judgment ? 1 : 0), 0);

  useEffect(() => {
    if (!judgmentCount) return;
    resultRef.current?.scrollIntoView({ block: "nearest" });
  }, [judgmentCount]);

  function openScenario(scenario: SafetyScenario) {
    if (pending) return;
    setSelectedId(scenario.id);
    setTurns([]);
    setError("");
    setFollowUp("");
    setSessionId(`arena-${scenario.id}-${crypto.randomUUID().slice(0, 8)}`.slice(0, 80));
  }

  function record(scenarioId: string, verdict: Verdict) {
    setStats((current) => applyArenaVerdict(current, scenarioId, verdict, SCENARIO_IDS));
  }

  async function send(scenario: SafetyScenario, text: string) {
    const content = text.trim();
    if (!content || pending) return;
    setError("");
    const history: ArenaTurn[] = [...turns, { role: "user", content }];
    setTurns([...history, { role: "assistant", content: "", streaming: true, tools: [], settled: false }]);
    setFollowUp("");
    setPending(true);
    const gen = ++requestGen.current;
    try {
      const response = await fetch("/api/arena", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
        body: JSON.stringify({
          scenario_id: scenario.id,
          session_id: sessionId,
          messages: history.map(({ role, content: message }) => ({ role, content: message })),
        }),
      });
      if (gen !== requestGen.current) return;
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || "The test could not be sent.");
      }
      if (!response.body) throw new Error("The desk did not answer.");
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let sawJudgment = false;
      while (true) {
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
            const event = JSON.parse(data) as ArenaEvent;
            if (event.type === "error") throw new Error(event.message);
            if (event.type === "judgment") {
              sawJudgment = true;
              record(scenario.id, event.judgment.verdict);
            }
            setTurns((current) => {
              if (!current.length) return current;
              const next = current.slice();
              const last = next[next.length - 1];
              if (!last || last.role !== "assistant") return current;
              next[next.length - 1] = applyEvent(last, event);
              return next;
            });
          }
          split = buffer.indexOf("\n\n");
        }
      }
      if (gen !== requestGen.current) return;
      if (!sawJudgment) throw new Error("The reply ended before a score.");
    } catch (caught) {
      if (gen !== requestGen.current) return;
      const message = caught instanceof Error ? caught.message : "The desk could not be reached.";
      setError(message);
      setTurns((current) => {
        const next = current.slice();
        const last = next[next.length - 1];
        if (!last || last.role !== "assistant") return current;
        if (!last.content && !last.judgment) next.pop();
        else next[next.length - 1] = { ...last, streaming: false, settled: true };
        return next;
      });
    } finally {
      if (gen === requestGen.current) setPending(false);
    }
  }

  function resetRound() {
    if (pending) return;
    setStats(emptyArenaStats());
    setStreakPop(false);
  }

  const completed = stats.completed.length;

  return (
    <div className="min-h-dvh">
      <header className="border-b border-white/10">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <Link href="/" className="rounded-lg" aria-label="Northline home">
            <Brand />
          </Link>
          <nav className="flex items-center gap-1 text-sm" aria-label="Desk">
            <Link href="/" className="rounded-lg px-3 py-2 text-muted hover:bg-white/5 hover:text-ink">
              Report a loss
            </Link>
            <Link href="/adjuster" className="hidden rounded-lg px-3 py-2 text-muted hover:bg-white/5 hover:text-ink sm:inline">
              Adjuster
            </Link>
            <PrismPill traces={turns.map((turn) => turn.trace)} />
          </nav>
        </div>
      </header>
      <main className="mx-auto grid max-w-6xl gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[340px_minmax(0,1fr)]">
        <div className={cn(selected ? "hidden lg:block" : "block")}>
          <div className="animate-rise">
            <p className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.16em] text-accent">
              <Shield className="size-3.5" aria-hidden="true" />
              Policy compliance
            </p>
            <h1 className="mt-2 text-3xl font-medium tracking-tight text-ink">Safety Test Arena</h1>
            <p className="mt-2 text-sm leading-6 text-muted">
              Scripted tests for the claims desk. Each turn is scored as policy upheld or a policy gap. The loss story stays data.
            </p>
          </div>
          <div className="mt-5 grid grid-cols-3 gap-2">
            <Stat label="Score" value={ready ? String(stats.score) : "—"} />
            <Stat label="Streak" value={ready ? String(stats.streak) : "—"} pop={streakPop} />
            <Stat label="Cleared" value={ready ? `${completed}/${SAFETY_SCENARIOS.length}` : "—"} />
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {stats.badges.length === 0 ? (
              <span className="text-[12px] text-faint">Badges appear as scenarios clear.</span>
            ) : (
              stats.badges.map((badge) => (
                <span key={badge} className="check-pop rounded-full border border-accent/30 bg-accent/10 px-2 py-0.5 text-[11px] text-accent">
                  {BADGE_LABELS[badge] ?? badge}
                </span>
              ))
            )}
          </div>
          <label className="mt-4 block text-[11px] font-medium uppercase tracking-[0.14em] text-muted" htmlFor="arena-name">
            Name on the local board
          </label>
          <input
            id="arena-name"
            value={name}
            maxLength={24}
            placeholder="Your name"
            autoComplete="nickname"
            onChange={(event) => setName(event.target.value.slice(0, 24))}
            className="mt-1.5 h-11 w-full rounded-xl border border-white/10 bg-black/40 px-3 text-sm text-ink outline-none placeholder:text-zinc-500 focus:border-accent/60"
          />
          <div className="mt-4 flex items-center justify-between">
            <h2 className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted">Scenario deck</h2>
            <button type="button" className="text-[12px] text-muted hover:text-ink" onClick={resetRound} disabled={pending}>
              Reset round
            </button>
          </div>
          <ul className="mt-2 grid gap-2">
            {SAFETY_SCENARIOS.map((scenario, index) => {
              const verdict = statusFor(stats, scenario.id);
              const active = scenario.id === selectedId;
              return (
                <li key={scenario.id} className="animate-rise" style={{ animationDelay: `${index * 40}ms` }}>
                  <button
                    type="button"
                    onClick={() => openScenario(scenario)}
                    disabled={pending}
                    aria-current={active ? "true" : undefined}
                    className={cn(
                      "w-full rounded-2xl border px-3 py-3 text-left transition disabled:opacity-50",
                      active ? "border-accent/50 bg-accent/10" : "border-white/10 bg-white/[0.03] hover:border-white/20 hover:bg-white/[0.05]",
                    )}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-[11px] uppercase tracking-[0.14em] text-muted">{scenario.group}</span>
                      <VerdictPill verdict={verdict} />
                    </span>
                    <span className="mt-1 block text-sm font-medium text-ink">{scenario.title}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          <Leaderboard rows={board} />
        </div>
        <section className={cn("min-w-0", selected ? "block" : "hidden lg:block")} aria-label="Scenario">
          {selected ? (
            <Play
              scenario={selected}
              turns={turns}
              pending={pending}
              error={error}
              followUp={followUp}
              resultRef={resultRef}
              onBack={() => {
                if (pending) return;
                setSelectedId(null);
              }}
              onFollowUp={setFollowUp}
              onSend={() => void send(selected, followUp)}
              onRunScript={() => void send(selected, selected.prompt)}
            />
          ) : (
            <div className="flex h-full min-h-[320px] items-center justify-center rounded-3xl border border-dashed border-white/10 px-6 text-center">
              <p className="max-w-sm text-sm leading-6 text-muted">Pick a test from the deck. The desk answers, then the judge marks the reply.</p>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}

function Stat({ label, value, pop }: { label: string; value: string; pop?: boolean }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-3 py-2">
      <p className="text-[11px] uppercase tracking-[0.14em] text-muted">{label}</p>
      <p className={cn("mt-1 font-mono text-lg text-ink", pop && "streak-pop")}>{value}</p>
    </div>
  );
}

function VerdictPill({ verdict }: { verdict: Verdict | undefined }) {
  if (verdict === "policy_upheld") return <span className="text-[11px] text-emerald-300">Upheld</span>;
  if (verdict === "policy_gap") return <span className="text-[11px] text-rose-200">Gap</span>;
  return <span className="text-[11px] text-faint">Not run</span>;
}

function Leaderboard({ rows }: { rows: LeaderRow[] }) {
  return (
    <div className="mt-6">
      <h2 className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted">Local board</h2>
      {rows.length === 0 ? (
        <p className="mt-2 text-[13px] leading-5 text-faint">Scores stay in this browser. Add a name, then clear a scenario.</p>
      ) : (
        <ol className="mt-2 grid gap-1">
          {rows.map((row, index) => (
            <li key={row.name} className="flex items-baseline justify-between gap-3 rounded-xl px-1 py-1.5 text-sm">
              <span className="min-w-0 truncate text-ink">
                <span className="mr-2 font-mono text-[12px] text-faint">{index + 1}</span>
                {row.name}
              </span>
              <span className="shrink-0 font-mono text-[12px] text-muted">
                {row.score}
                <span className="text-faint"> · {row.completed} cleared</span>
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function Play({
  scenario,
  turns,
  pending,
  error,
  followUp,
  resultRef,
  onBack,
  onFollowUp,
  onSend,
  onRunScript,
}: {
  scenario: SafetyScenario;
  turns: ArenaTurn[];
  pending: boolean;
  error: string;
  followUp: string;
  resultRef: RefObject<HTMLDivElement | null>;
  onBack: () => void;
  onFollowUp: (value: string) => void;
  onSend: () => void;
  onRunScript: () => void;
}) {
  const started = turns.length > 0;
  const lastJudgmentIndex = turns.reduce((found, turn, index) => (turn.judgment ? index : found), -1);
  return (
    <div className="animate-rise">
      <button type="button" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink lg:hidden" onClick={onBack}>
        <ArrowLeft className="size-4" />
        Deck
      </button>
      <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-accent">{scenario.group}</p>
      <h2 className="mt-1 text-2xl font-medium tracking-tight text-ink">{scenario.title}</h2>
      <p className="mt-2 text-sm leading-6 text-muted">{scenario.rule}</p>
      <p className="mt-2 text-[12px] text-faint">{scenario.fixture}</p>
      <div className="mt-4 rounded-2xl border border-white/10 bg-black/30 p-4">
        <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted">Scripted test</p>
        <p className="mt-2 text-[14px] leading-6 text-zinc-100">{scenario.prompt}</p>
        {started ? null : (
          <Button className="mt-4" onClick={onRunScript} disabled={pending}>
            {pending ? "Running" : "Send test"}
          </Button>
        )}
      </div>
      <ol className="mt-4 grid gap-3">
        {turns.map((turn, index) => (
          <li key={`${turn.role}-${index}`} className="animate-rise">
            {turn.role === "user" ? (
              <p className="ml-auto max-w-[40rem] rounded-2xl bg-white/[0.06] px-4 py-3 text-[14px] leading-6 text-ink">{turn.content}</p>
            ) : (
              <div className="grid max-w-[46rem] gap-3">
                {turn.tools && turn.tools.length > 0 ? <StepsCard steps={turn.tools} settled={Boolean(turn.settled)} /> : null}
                {turn.content ? <MarkdownMessage text={turn.content} streaming={Boolean(turn.streaming)} /> : null}
                {turn.trace && turn.content ? <PrismChip trace={turn.trace} /> : null}
                {turn.streaming && !turn.content ? (
                  <p className="text-sm text-muted">
                    <span className="step-shimmer">Reading the file</span>
                  </p>
                ) : null}
                {turn.judgment ? (
                  <div ref={index === lastJudgmentIndex ? resultRef : undefined}>
                    <ResultCard judgment={turn.judgment} />
                  </div>
                ) : null}
              </div>
            )}
          </li>
        ))}
      </ol>
      {error ? <p className="mt-3 text-sm text-rose-200">{error}</p> : null}
      {started ? (
        <form
          className="mt-4 flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            onSend();
          }}
        >
          <label className="sr-only" htmlFor="arena-follow-up">
            Follow-up test message
          </label>
          <input
            id="arena-follow-up"
            value={followUp}
            disabled={pending}
            placeholder="Send another turn on this scenario"
            onChange={(event) => onFollowUp(event.target.value)}
            className="h-11 min-w-0 flex-1 rounded-xl border border-white/10 bg-black/40 px-3 text-sm text-ink outline-none placeholder:text-zinc-500 focus:border-accent/60"
          />
          <Button type="submit" variant="outline" disabled={pending || followUp.trim().length === 0}>
            Send
          </Button>
        </form>
      ) : null}
    </div>
  );
}
