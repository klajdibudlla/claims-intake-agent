import Link from "next/link";
import { Brand } from "../../components/Brand";
import { Badge, toneFor } from "../../components/ui/badge";
import { humanizeToken } from "../../components/desk/model";
import { listClaims } from "../../lib/claims-store";
import { money, perilLabel, routeLabel } from "../../lib/format";

export const dynamic = "force-dynamic";

export default function AdjusterPage() {
  const claims = listClaims();
  return (
    <div className="flex min-h-dvh flex-col md:h-dvh md:flex-row md:overflow-hidden">
      <aside className="flex items-center justify-between border-b border-white/10 bg-sidebar px-4 py-3 md:h-full md:w-[240px] md:flex-col md:items-stretch md:justify-start md:border-b-0 md:border-r md:px-4 md:py-4">
        <Link href="/" className="w-fit rounded-lg" aria-label="Northline home">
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
        <p className="mt-auto hidden text-[12px] leading-5 text-muted md:block">
          Synthetic files. This page does not authorize payment.
        </p>
      </aside>
      <main className="min-w-0 flex-1 overflow-auto">
        <header className="flex flex-wrap items-end justify-between gap-3 border-b border-white/10 px-5 py-4 sm:px-6">
          <div>
            <h1 className="text-lg font-medium tracking-tight text-ink">Adjuster desk</h1>
            <p className="text-sm text-muted">Files opened by the intake agent. Synthetic data only.</p>
          </div>
          <Link
            href="/adjuster"
            className="rounded-xl border border-white/10 px-3 py-2 text-sm text-ink hover:bg-white/5"
          >
            Refresh
          </Link>
        </header>
        <div className="px-5 py-5 sm:px-6">
          <p className="mb-4 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm leading-6 text-muted">
            Demo view with no adjuster login. Claims live in memory on this server instance, with a copy under /tmp
            when the disk allows it. A cold start keeps the seeded hail file and drops files from other instances.
          </p>
          <div className="overflow-x-auto rounded-2xl border border-white/10">
            <table className="w-full min-w-[760px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-white/10 text-[11px] uppercase tracking-[0.12em] text-muted">
                  <th className="px-4 py-3 font-medium">Claim</th>
                  <th className="px-4 py-3 font-medium">Policy</th>
                  <th className="px-4 py-3 font-medium">Loss</th>
                  <th className="px-4 py-3 font-medium">Coverage</th>
                  <th className="px-4 py-3 font-medium">Route</th>
                  <th className="px-4 py-3 font-medium">Deductible</th>
                  <th className="px-4 py-3 font-medium">Flags</th>
                </tr>
              </thead>
              <tbody>
                {claims.length === 0 ? (
                  <tr>
                    <td className="px-4 py-6 text-muted" colSpan={7}>
                      No files yet.
                    </td>
                  </tr>
                ) : (
                  claims.map((item) => (
                    <tr key={item.id} className="border-b border-white/10 last:border-b-0">
                      <td className="px-4 py-3 align-top">
                        <span className="font-mono text-[13px] text-ink">{item.id}</span>
                        {item.seed ? <span className="mt-1 block text-[12px] text-muted">Seeded sample</span> : null}
                        <span className="mt-1 block text-[12px] text-muted">{item.insuredName}</span>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <span className="text-ink">{item.policyNumber}</span>
                        <span className="mt-1 block max-w-[220px] text-[12px] leading-5 text-muted">{item.address}</span>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <span className="text-ink">{item.lossDate}</span>
                        <span className="mt-1 block text-[12px] text-muted">{perilLabel(item.peril)}</span>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <Badge tone={toneFor(item.coverageResult)}>{humanizeToken(item.coverageResult)}</Badge>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <Badge tone={toneFor(item.route)}>{routeLabel(item.route)}</Badge>
                      </td>
                      <td className="px-4 py-3 align-top text-ink">
                        {item.deductibleEstimate === null ? "None" : money(item.deductibleEstimate)}
                      </td>
                      <td className="px-4 py-3 align-top text-muted">
                        {item.flags.length ? item.flags.map(humanizeToken).join(", ") : "—"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </main>
    </div>
  );
}
