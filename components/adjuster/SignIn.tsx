"use client";

import Link from "next/link";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Brand } from "../Brand";
import { Button } from "../ui/button";

const fieldClass =
  "h-11 w-full rounded-xl border border-white/10 bg-black/40 px-3 text-sm text-ink outline-none transition placeholder:text-zinc-500 focus:border-accent/60";

export function AdjusterSignIn({
  demoPasscode,
  onSignedIn,
}: {
  demoPasscode: string | null;
  onSignedIn: (adjuster: { id: string; name: string }) => void;
}) {
  const [passcode, setPasscode] = useState(demoPasscode ?? "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function submit(next = passcode) {
    setError("");
    setPending(true);
    try {
      const response = await fetch("/api/adjuster/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passcode: next }),
      });
      const body = (await response.json().catch(() => ({}))) as { error?: string; id?: string; name?: string };
      if (!response.ok || !body.id || !body.name) {
        setError(typeof body.error === "string" ? body.error : "That passcode does not match.");
        return;
      }
      onSignedIn({ id: body.id, name: body.name });
    } catch {
      setError("The desk could not be reached.");
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="relative min-h-dvh">
      <header className="flex items-center justify-between px-5 py-5 sm:px-8">
        <Link href="/" aria-label="Home">
          <Brand />
        </Link>
        <Link href="/" className="text-sm text-muted hover:text-ink">
          Report a loss
        </Link>
      </header>
      <div className="mx-auto flex w-full max-w-[440px] flex-col px-5 pb-16 pt-6 sm:pt-14">
        <h1 className="text-[2rem] font-medium tracking-tight text-ink">Covey adjuster desk</h1>
        <p className="mt-2 text-sm leading-6 text-muted">
          Avery Quinn reviews files the intake agent routed to a person. The agent never approves or denies.
        </p>
        <form
          className="glass mt-8 rounded-3xl p-4 sm:p-5"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <label className="grid gap-1.5 text-sm text-muted" htmlFor="adjuster-passcode">
            Demo passcode
            <input
              id="adjuster-passcode"
              className={fieldClass}
              type="password"
              autoComplete="off"
              value={passcode}
              required
              onChange={(event) => setPasscode(event.target.value)}
            />
          </label>
          {demoPasscode ? (
            <p className="mt-3 text-[12px] leading-5 text-muted">
              Hackathon default, demo only: <span className="font-mono text-ink">{demoPasscode}</span>. Set{" "}
              <span className="font-mono">ADJUSTER_PASSCODE</span> to replace it.
            </p>
          ) : (
            <p className="mt-3 text-[12px] leading-5 text-muted">This deployment uses a configured passcode.</p>
          )}
          {error ? (
            <p className="mt-3 text-sm text-rose-200" role="alert">
              {error}
            </p>
          ) : null}
          <Button type="submit" className="mt-4 w-full" disabled={pending}>
            {pending ? <Loader2 className="animate-spin" /> : null}
            {pending ? "Checking" : "Open the desk"}
          </Button>
        </form>
      </div>
    </main>
  );
}
