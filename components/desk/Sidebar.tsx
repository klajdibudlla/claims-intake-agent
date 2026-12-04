import Link from "next/link";
import { Plus } from "lucide-react";
import { Brand } from "../Brand";
import { Button } from "../ui/button";
import { cn } from "../ui/cn";
import { dollars, relativeTime, type Profile, type StoredSession } from "./model";

export function Sidebar({
  open,
  profile,
  sessions,
  activeId,
  pending,
  onClose,
  onNew,
  onOpen,
  onSignOut,
}: {
  open: boolean;
  profile: Profile;
  sessions: StoredSession[];
  activeId: string;
  pending: boolean;
  onClose: () => void;
  onNew: () => void;
  onOpen: (id: string) => void;
  onSignOut: () => void;
}) {
  return (
    <>
      {open ? (
        <button
          type="button"
          className="fixed inset-0 z-30 bg-black/60 lg:hidden"
          aria-label="Close menu"
          onClick={onClose}
        />
      ) : null}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-[272px] flex-col border-r border-white/10 bg-sidebar transition-transform duration-200 lg:static lg:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="px-3 pb-2 pt-4">
          <Link href="/" className="inline-flex rounded-lg" aria-label="Northline home">
            <Brand />
          </Link>
          <Button className="mt-4 w-full justify-start" variant="outline" onClick={onNew} disabled={pending}>
            <Plus />
            New claim
          </Button>
        </div>
        <p className="px-4 pb-1 pt-3 text-[11px] font-medium uppercase tracking-[0.14em] text-muted">Recent</p>
        <div className="min-h-0 flex-1 overflow-y-auto px-2">
          {sessions.length === 0 ? (
            <p className="px-2 py-2 text-sm text-muted">No notices yet.</p>
          ) : (
            <ul className="grid gap-0.5">
              {sessions.map((session) => {
                const active = session.id === activeId;
                return (
                  <li key={session.id}>
                    <button
                      type="button"
                      title={session.title}
                      aria-current={active ? "page" : undefined}
                      disabled={pending}
                      className={cn(
                        "flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left disabled:opacity-50",
                        active ? "bg-white/[0.07] text-ink" : "text-muted hover:bg-white/[0.04] hover:text-ink",
                      )}
                      onClick={() => onOpen(session.id)}
                    >
                      <span className="min-w-0 flex-1 truncate text-sm">{session.title}</span>
                      <span className="shrink-0 text-[11px] text-faint">{relativeTime(session.updatedAt)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <div className="border-t border-white/10 p-3 pb-4">
          <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3">
            <p className="text-sm text-ink">{profile.namedInsured}</p>
            <p className="font-mono text-[12px] text-muted">{profile.policyNumber}</p>
            <p className="mt-2 text-[12px] leading-5 text-muted">{profile.premisesAddress}</p>
            <p className="mt-1 text-[12px] leading-5 text-muted">
              In force {profile.periodStart} to {profile.periodEnd}
            </p>
            <p className="mt-2 text-[12px] leading-5 text-muted">
              Dwelling {dollars(profile.coverageALimit)}
              <span className="mt-0.5 block">
                Deductible {dollars(profile.deductibleAllOther)} · wind/hail {dollars(profile.windHailDeductible)}
              </span>
            </p>
          </div>
          <Link
            href="/arena"
            className="mt-2 block rounded-lg px-2 py-1.5 text-center text-[13px] text-muted hover:bg-white/5 hover:text-ink"
          >
            Safety tests
          </Link>
          <div className="mt-1 grid grid-cols-2 gap-1">
            <Link
              href="/adjuster"
              className="rounded-lg px-2 py-1.5 text-center text-[13px] text-muted hover:bg-white/5 hover:text-ink"
            >
              Adjuster
            </Link>
            <button
              type="button"
              className="rounded-lg px-2 py-1.5 text-[13px] text-muted hover:bg-white/5 hover:text-ink"
              onClick={onSignOut}
            >
              Sign out
            </button>
          </div>
          <p className="mt-3 px-1 text-[11px] leading-4 text-faint">Synthetic demo. Not a payment decision.</p>
        </div>
      </aside>
    </>
  );
}
