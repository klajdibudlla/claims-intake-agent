import Link from "next/link";
import { listClaims } from "../../lib/claims-store";
import { money, perilLabel, routeLabel } from "../../lib/format";

export const dynamic = "force-dynamic";

export default function AdjusterPage() {
  const claims = listClaims();
  return (
    <main className="shell">
      <div className="row">
        <div className="lede">
          <h1>Adjuster desk</h1>
          <p>Files opened by the intake agent. Synthetic data only. This page does not authorize payment.</p>
        </div>
        <Link href="/adjuster">Refresh</Link>
      </div>
      <p className="banner">
        Demo view with no adjuster login. Claims live in memory on this server instance, with a copy under /tmp when
        the disk allows it. A cold start keeps the seeded hail file and drops files from other instances.
      </p>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Claim</th>
              <th>Policy</th>
              <th>Loss</th>
              <th>Coverage</th>
              <th>Route</th>
              <th>Deductible</th>
              <th>Flags</th>
            </tr>
          </thead>
          <tbody>
            {claims.map((claim) => (
              <tr key={claim.id}>
                <td>
                  <strong>{claim.id}</strong>
                  {claim.seed ? <div className="meta">Seeded sample</div> : null}
                  <div className="meta">{claim.insuredName}</div>
                </td>
                <td>
                  {claim.policyNumber}
                  <div className="meta">{claim.address}</div>
                </td>
                <td>
                  {claim.lossDate}
                  <div className="meta">{perilLabel(claim.peril)}</div>
                </td>
                <td>
                  <span className={`badge ${claim.coverageResult}`}>{claim.coverageResult}</span>
                </td>
                <td>
                  <span className={`badge ${claim.route}`}>{routeLabel(claim.route)}</span>
                </td>
                <td>{claim.deductibleEstimate === null ? "None" : money(claim.deductibleEstimate)}</td>
                <td>{claim.flags.length ? claim.flags.join(", ") : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}
