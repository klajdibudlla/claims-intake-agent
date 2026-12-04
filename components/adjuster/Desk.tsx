"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Brand } from "../Brand";
import { Badge, toneFor } from "../ui/badge";
import { claimAge, claimPriority, inAdjusterQueue, priorityLabel, statusLabel } from "../../lib/claim-meta";
import { perilLabel, routeLabel } from "../../lib/format";
import type { Claim } from "../../lib/types";
import { ClaimDetail } from "./Detail";
import { AdjusterSignIn } from "./SignIn";

type Scope = "queue" | "all";
type Adjuster = { id: string; name: string };

const panel = "glass-inset rounded-2xl";

function ordered(claims: Claim[], scope: Scope): Claim[] {
  const copy = [...claims];
  if (scope === "all") return copy.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  const rank = { high: 0, normal: 1, low: 2 } as const;
  return copy.sort((a, b) => {
    const byPriority = rank[claimPriority(a)] - rank[claimPriority(b)];
    if (byPriority !== 0) return byPriority;
    return a.createdAt < b.createdAt ? 1 : -1;
  });
}

export function AdjusterDesk({
  initialAdjuster,
  demoPasscode,
}: {
  initialAdjuster: Adjuster | null;
  demoPasscode: string | null;
}) {
  const [adjuster, setAdjuster] = useState<Adjuster | null>(initialAdjuster);
  const [scope, setScope] = useState<Scope>("queue");
  const [claims, setClaims] = useState<Claim[]>([]);
  const [mode, setMode] = useState<"blob" | "file">("file");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!adjuster) return;
    let stop = false;
    let generation = 0;
    async function pull() {
      const token = ++generation;
      try {
        const response = await fetch(`/api/adjuster/claims?scope=${scope}`, { cache: "no-store" });
        if (stop || token !== generation) return;
        if (response.status === 401) {
          setAdjuster(null);
          return;
        }
        const body = (await response.json()) as { claims?: Claim[]; mode?: "blob" | "file"; error?: string };
        if (!response.ok || !body.claims) {
          setError(body.error || "The queue could not be loaded.");
          return;
        }
        setError("");
        setMode(body.mode === "blob" ? "blob" : "file");
        setClaims(body.claims);
        setSelectedId((current) => {
          if (current && body.claims?.some((claim) => claim.id === current)) return current;
          const next = ordered(body.claims ?? [], scope);
          return next[0]?.id ?? null;
        });
      } catch {
        if (!stop && token === generation) setError("The queue could not be loaded.");
      }
    }
    void pull();
    const timer = window.setInterval(() => void pull(), 4000);
    return () => {
      stop = true;
      window.clearInterval(timer);
    };
  }, [adjuster, scope]);

  async function signOut() {
    await fetch("/api/adjuster/logout", { method: "POST" });
    setAdjuster(null);
    setClaims([]);
    setSelectedId(null);
  }

  if (!adjuster) return <AdjusterSignIn demoPasscode={demoPasscode} onSignedIn={setAdjuster} />;

  const visible = ordered(claims, scope);
  const selected = visible.find((claim) => claim.id === selectedId) ?? null;
  const waiting = claims.filter((claim) => inAdjusterQueue(claim)).length;

  return (
    <div className="flex min-h-dvh flex-col md:h-dvh md:flex-row md:overflow-hidden">
      <aside className="glass-rail flex items-center justify-between px-4 py-3 md:h-full md:w-[240px] md:flex-col md:items-stretch md:justify-start md:px-4 md:py-4">
        <Link href="/" className="w-fit rounded-lg" aria-label="Home">
          <Brand />
        </Link>
        <nav className="flex gap-1 text-sm md:mt-6 md:grid" aria-label="Desk">
          <Link href="/" className="rounded-lg px-3 py-2 text-muted hover:bg-white/5 hover:text-ink">
            Report a loss
          </Link>
          <Link href="/arena" className="rounded-lg px-3 py-2 text-muted hover:bg-white/5 hover:text-ink">
            Safety tests
          </Link>
          <Link href="/adjuster" className="rounded-lg bg-white/[0.06] px-3 py-2 text-ink" aria-current="page">
            Adjuster desk
          </Link>
        </nav>
        <div className="mt-4 hidden md:block">
          <p className="text-sm text-ink">{adjuster.name}</p>
          <p className="mt-1 text-[12px] leading-5 text-muted">Demo adjuster. Decisions here are human.</p>
          <button type="button" className="mt-3 text-[13px] text-muted hover:text-ink" onClick={() => void signOut()}>
            Sign out
          </button>
        </div>
        <p className="mt-auto hidden text-[12px] leading-5 text-muted md:block">
          {mode === "blob"
            ? "Shared queue on the private Blob store."
            : "This instance only. BLOB_READ_WRITE_TOKEN shares the queue."}
        </p>
      </aside>
      <main className="flex min-w-0 flex-1 flex-col md:overflow-hidden">
        <header className="flex flex-wrap items-end justify-between gap-3 border-b border-white/10 px-5 py-4 sm:px-6">
          <div>
            <h1 className="text-lg font-medium tracking-tight text-ink">Covey adjuster desk</h1>
            <p className="text-sm text-muted">
              {scope === "queue" ? `${waiting} waiting for a person` : `${claims.length} files`} · {adjuster.name}
            </p>
          </div>
          <div className="flex rounded-xl border border-white/10 p-1" role="group" aria-label="Claim filter">
            {(["queue", "all"] as const).map((item) => (
              <button
                key={item}
                type="button"
                aria-pressed={scope === item}
                className={`rounded-lg px-3 py-1.5 text-sm ${scope === item ? "bg-white/[0.08] text-ink" : "text-muted hover:text-ink"}`}
                onClick={() => setScope(item)}
              >
                {item === "queue" ? "Queue" : "All"}
              </button>
            ))}
          </div>
        </header>
        {error ? (
          <p className="px-5 pt-4 text-sm text-rose-200 sm:px-6" role="alert">
            {error}
          </p>
        ) : null}
        <div className="grid min-h-0 flex-1 md:grid-cols-[minmax(260px,340px)_minmax(0,1fr)]">
          <div className="border-b border-white/10 md:overflow-y-auto md:border-b-0 md:border-r">
            {visible.length === 0 ? (
              <p className="px-5 py-6 text-sm leading-6 text-muted">
                {scope === "queue"
                  ? "Nothing is waiting. Fast-track files stay off this list until you choose All."
                  : "No files yet."}
              </p>
            ) : (
              <ul>
                {visible.map((claim) => {
                  const active = claim.id === selected?.id;
                  const priority = claimPriority(claim);
                  return (
                    <li key={claim.id} className="border-b border-white/10">
                      <button
                        type="button"
                        aria-current={active ? "true" : undefined}
                        className={`flex w-full flex-col gap-2 px-4 py-3 text-left ${active ? "bg-white/[0.06]" : "hover:bg-white/[0.03]"}`}
                        onClick={() => setSelectedId(claim.id)}
                      >
                        <span className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[13px] text-ink">{claim.id}</span>
                          <span className="text-[12px] text-muted">{claimAge(claim.createdAt)}</span>
                        </span>
                        <span className="text-sm text-ink">{claim.insuredName}</span>
                        <span className="text-[12px] text-muted">{perilLabel(claim.peril)}</span>
                        <span className="flex flex-wrap gap-1.5">
                          <Badge tone={toneFor(claim.status)}>{statusLabel(claim.status)}</Badge>
                          <Badge tone={toneFor(priority)}>{priorityLabel(priority)}</Badge>
                          <Badge tone={toneFor(claim.route)}>{routeLabel(claim.route)}</Badge>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <div className="min-w-0 md:overflow-y-auto">
            {selected ? (
              <div className="px-4 py-4 sm:px-6">
                <ClaimDetail
                  key={selected.id}
                  claim={selected}
                  onUnauthorized={() => setAdjuster(null)}
                  onUpdated={(next) => {
                    setClaims((current) => current.map((item) => (item.id === next.id ? next : item)));
                    if (scope === "queue" && !inAdjusterQueue(next)) setScope("all");
                  }}
                />
              </div>
            ) : (
              <div className="px-6 py-8">
                <div className={`${panel} px-4 py-5`}>
                  <p className="text-sm text-ink">Select a file</p>
                  <p className="mt-2 text-sm leading-6 text-muted">The queue shows adjuster review and human escalation.</p>
                </div>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
