import Link from "next/link";
import { Loader2 } from "lucide-react";
import { Brand } from "../Brand";
import { Button } from "../ui/button";
import { SAMPLES } from "./model";

const fieldClass =
  "h-11 w-full rounded-xl border border-white/10 bg-black/40 px-3 text-sm text-ink outline-none transition placeholder:text-zinc-500 focus:border-accent/60";

export function SignIn({
  policyNumber,
  lastName,
  pending,
  error,
  onPolicyNumber,
  onLastName,
  onSubmit,
}: {
  policyNumber: string;
  lastName: string;
  pending: boolean;
  error: string;
  onPolicyNumber: (value: string) => void;
  onLastName: (value: string) => void;
  onSubmit: () => void;
}) {
  return (
    <main className="relative min-h-dvh overflow-x-hidden">
      <header className="flex items-center justify-between px-5 py-5 sm:px-8">
        <Link href="/" aria-label="Northline home">
          <Brand />
        </Link>
        <nav className="flex items-center gap-3 text-sm" aria-label="Desk">
          <Link href="/arena" className="text-muted transition hover:text-ink">
            Safety tests
          </Link>
          <Link href="/adjuster" className="text-muted transition hover:text-ink">
            Adjuster desk
          </Link>
        </nav>
      </header>
      <div className="mx-auto flex w-full max-w-[440px] flex-col px-5 pb-16 pt-6 sm:pt-14">
        <div className="animate-rise">
          <h1 className="text-[2rem] font-medium tracking-tight text-ink">Report a loss</h1>
          <p className="mt-2 text-sm leading-6 text-muted">
            Policy number and last name. The desk can read only that policy.
          </p>
          <form
            className="mt-8 rounded-3xl border border-white/10 bg-sidebar/80 p-4 shadow-[0_30px_80px_rgba(0,0,0,0.35)] sm:p-5"
            onSubmit={(event) => {
              event.preventDefault();
              onSubmit();
            }}
          >
            <div className="grid gap-3">
              <label className="grid gap-1.5 text-sm text-muted" htmlFor="policy-number">
                Policy number
                <input
                  id="policy-number"
                  className={fieldClass}
                  value={policyNumber}
                  autoComplete="off"
                  spellCheck={false}
                  required
                  onChange={(event) => onPolicyNumber(event.target.value)}
                />
              </label>
              <label className="grid gap-1.5 text-sm text-muted" htmlFor="last-name">
                Last name
                <input
                  id="last-name"
                  className={fieldClass}
                  value={lastName}
                  autoComplete="family-name"
                  required
                  onChange={(event) => onLastName(event.target.value)}
                />
              </label>
            </div>
            <div className="mt-5" role="radiogroup" aria-label="Sample logins">
              <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted">Sample logins</p>
              <div className="mt-2 grid gap-1.5">
                {SAMPLES.map((sample) => {
                  const selected = policyNumber === sample.policyNumber && lastName === sample.lastName;
                  return (
                    <button
                      key={sample.policyNumber}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      className={`rounded-2xl border px-3 py-2.5 text-left transition ${
                        selected
                          ? "border-accent/40 bg-accent/10"
                          : "border-white/10 bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.04]"
                      }`}
                      onClick={() => {
                        onPolicyNumber(sample.policyNumber);
                        onLastName(sample.lastName);
                      }}
                    >
                      <span className="flex items-baseline justify-between gap-3">
                        <span className="text-sm text-ink">{sample.who}</span>
                        <span className="font-mono text-[12px] text-muted">{sample.policyNumber}</span>
                      </span>
                      <span className="mt-0.5 block text-[12px] text-muted">
                        {sample.where} · last name {sample.lastName}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
            {error ? (
              <p className="mt-3 text-sm text-rose-200" role="alert">
                {error}
              </p>
            ) : null}
            <Button type="submit" className="mt-4 w-full" disabled={pending}>
              {pending ? <Loader2 className="animate-spin" /> : null}
              {pending ? "Checking" : "Continue"}
            </Button>
            <p className="mt-3 text-[12px] leading-5 text-muted">
              Synthetic policies. This is not a real insurer and it will not promise payment.
            </p>
          </form>
        </div>
      </div>
    </main>
  );
}
