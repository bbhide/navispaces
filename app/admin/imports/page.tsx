import type { Metadata } from "next";
import Link from "next/link";
import { q } from "@/lib/db";
import { day } from "@/lib/format";
import { freshness } from "@/lib/import/freshness";
import { tierCounts } from "@/lib/import/review";
import { HIDE_AFTER_DAYS } from "@/lib/publish";
import { checkStaff } from "@/lib/staff";
import { Enrichment } from "./Enrichment";
import { ImportButtons } from "./ImportButtons";

export const metadata: Metadata = { title: "Imports" };

interface Run {
  id: number; started_at: Date; started_by: string; dry_run: boolean;
  status: "running" | "done" | "refused" | "failed"; refused_reason: string | null; extract_at: Date | null;
  registrations: number | null; created: number | null; changed: number | null; unchanged: number | null; bad: number | null;
  projects_created: number | null; prices_changed: number | null;
  bad_rows: { file: string; line: number; why: string }[]; notes: string[];
}

const when = (d: Date) => d.toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
const n = (v: number | null) => (v === null ? "" : v.toLocaleString("en-IN"));
const ago = (days: number | null) => (days === null ? "" : days < 1 ? "today" : days === 1 ? "1 day ago" : `${n(days)} days ago`);
const STATUS = { running: "Running", done: "Finished", refused: "Refused", failed: "Failed" };

export default async function ImportsPage() {
  const check = await checkStaff("data");
  if (!check.ok) return null; // the layout says why
  const [runs, areas, fresh] = await Promise.all([q<Run>("select * from import_runs order by id desc limit 30"), tierCounts(), freshness()]);
  const total = areas.reduce((t, a) => ({ full: t.full + a.full, register: t.register + a.register, held: t.held + a.held }), { full: 0, register: 0, held: 0 });

  return (
    <>
      <h1>Imports</h1>
      <p>
        MahaRERA registrations and registered prices, from RERA Inspector&apos;s extract. An import never changes what staff entered,
        never publishes a project, and never marks a position as checked.
      </p>
      <ImportButtons ready={Boolean(process.env.RERA_EXTRACT_DIR)} running={runs.some((r) => r.status === "running")}
        fallTo={check.staff.role === "admin" && runs[0]?.refused_reason?.includes("--accept-fall") ? runs[0].registrations : null} />

      <Enrichment />

      {fresh.extractAt && (
        <section>
          <h2>How old the records are</h2>
          <p>
            The newest extract was made {ago(fresh.extractDays)}, on {when(fresh.extractAt)}.{" "}
            {fresh.newestRead && fresh.oldestRead && (
              <>The MahaRERA records in it were read between {day(fresh.oldestRead)} and {day(fresh.newestRead)}, the newest {ago(fresh.newestReadDays)}. That is the date that counts.</>
            )}
          </p>
          <p>
            A Register page is hidden when its record was read {HIDE_AFTER_DAYS} days ago or more.{" "}
            <b>{fresh.hidden ? `${n(fresh.hidden)} published ${fresh.hidden === 1 ? "page is" : "pages are"} hidden for this reason alone.` : "No published page is hidden for this reason alone."}</b>
            {fresh.waiting > 0 && ` ${n(fresh.waiting)} more, not yet published, could not be shown for the same reason.`}
            {(fresh.hidden > 0 || fresh.waiting > 0) && " Read the records again in RERA Inspector, make a new extract and import it."}
          </p>
        </section>
      )}

      <section>
        <h2>Runs</h2>
        {runs.length ? (
          <div className="admin-scroll" tabIndex={0} role="region" aria-label="Table, scrolls sideways">
            <table className="admin-table">
              <thead><tr>
                <th>Started</th><th>Result</th><th>Extract of</th><th>Registrations</th><th>New</th><th>Changed</th><th>Unchanged</th>
                <th>Bad rows</th><th>New projects</th><th>Prices changed</th>
              </tr></thead>
              <tbody>
                {runs.map((r) => (
                  <tr key={r.id} className={r.status === "refused" || r.status === "failed" ? "is-bad" : undefined}>
                    <td>{when(r.started_at)}<br /><span className="small muted">{r.started_by}</span></td>
                    <td>
                      {STATUS[r.status]}{r.dry_run && " (dry run, nothing kept)"}
                      {r.refused_reason && <div className="small">{r.refused_reason}</div>}
                      {r.notes.map((note) => <div key={note} className="small muted">{note}</div>)}
                    </td>
                    <td>{r.extract_at && when(r.extract_at)}</td>
                    <td>{n(r.registrations)}</td><td>{n(r.created)}</td><td>{n(r.changed)}</td><td>{n(r.unchanged)}</td>
                    <td>
                      {r.bad_rows.length ? (
                        <details>
                          <summary>{n(r.bad)}</summary>
                          <ul className="small">{r.bad_rows.map((b) => <li key={`${b.file} ${b.line}`}>{b.file} line {b.line}: {b.why}</li>)}</ul>
                        </details>
                      ) : n(r.bad)}
                    </td>
                    <td>{n(r.projects_created)}</td><td>{n(r.prices_changed)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="muted">Nothing has been imported yet.</p>}
      </section>

      <section>
        <h2>Projects by area and tier</h2>
        <p>
          A project is placed in an area once its position is trusted or accepted in <Link href="/admin/review">position review</Link>. Until
          then it is counted by the place name in its filing.
        </p>
        <div className="admin-scroll" tabIndex={0} role="region" aria-label="Table, scrolls sideways">
          <table className="admin-table">
            <thead><tr><th>Area</th><th>Full</th><th>Register</th><th>Held</th></tr></thead>
            <tbody>
              {areas.map((a) => (
                <tr key={`${a.area} ${a.placed}`}>
                  <td>{a.area}{!a.placed && <span className="small muted"> (by filed name)</span>}</td>
                  <td>{n(a.full)}</td><td>{n(a.register)}</td><td>{n(a.held)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><th>All</th><td>{n(total.full)}</td><td>{n(total.register)}</td><td>{n(total.held)}</td></tr></tfoot>
          </table>
        </div>
      </section>
    </>
  );
}
