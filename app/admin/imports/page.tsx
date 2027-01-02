import type { Metadata } from "next";
import Link from "next/link";
import { q } from "@/lib/db";
import { day } from "@/lib/format";
import { freshness } from "@/lib/import/freshness";
import { tierCounts } from "@/lib/import/review";
import { HIDE_AFTER_DAYS } from "@/lib/publish";
import { checkStaff } from "@/lib/staff";
import { DataTable, type TableColumn } from "../_ui/DataTable";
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

const RUN_COLUMNS: TableColumn[] = [
  { key: "started", label: "Started" }, { key: "result", label: "Result" }, { key: "extract", label: "Extract of" },
  ...["Registrations", "New", "Changed", "Unchanged", "Bad rows", "New projects", "Prices changed"].map((label) => ({ key: label, label, number: true })),
];
const AREA_COLUMNS: TableColumn[] = [{ key: "area", label: "Area" }, ...["Full", "Register", "Held"].map((label) => ({ key: label, label, number: true }))];

export default async function ImportsPage() {
  const check = await checkStaff("data");
  if (!check.ok) return null; // the layout says why
  const [runs, areas, fresh] = await Promise.all([q<Run>("select * from import_runs order by id desc limit 30"), tierCounts(), freshness()]);
  const total = areas.reduce((t, a) => ({ full: t.full + a.full, register: t.register + a.register, held: t.held + a.held }), { full: 0, register: 0, held: 0 });

  return (
    <>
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
        <DataTable label="Runs" columns={RUN_COLUMNS} empty="Nothing has been imported yet."
          rows={runs.map((r) => ({
            id: String(r.id), bad: r.status === "refused" || r.status === "failed",
            cells: [
              <>{when(r.started_at)}<br /><span className="small muted">{r.started_by}</span></>,
              <>
                <span className={r.status === "done" ? "tag tag-ok" : r.status === "running" ? "tag" : "tag tag-stop"}>{STATUS[r.status]}</span>{r.dry_run && " (dry run, nothing kept)"}
                {r.refused_reason && <div className="small">{r.refused_reason}</div>}
                {r.notes.map((note) => <div key={note} className="small muted">{note}</div>)}
              </>,
              r.extract_at && when(r.extract_at),
              n(r.registrations), n(r.created), n(r.changed), n(r.unchanged),
              r.bad_rows.length ? (
                <details>
                  <summary>{n(r.bad)}</summary>
                  <ul className="small">{r.bad_rows.map((b) => <li key={`${b.file} ${b.line}`}>{b.file} line {b.line}: {b.why}</li>)}</ul>
                </details>
              ) : n(r.bad),
              n(r.projects_created), n(r.prices_changed),
            ],
          }))} />
      </section>

      <section>
        <h2>Projects by area and tier</h2>
        <p>
          A project is placed in an area once its position is trusted or accepted in <Link href="/admin/review">position review</Link>. Until
          then it is counted by the place name in its filing.
        </p>
        <DataTable label="Projects by area and tier" columns={AREA_COLUMNS} empty="No projects yet."
          rows={areas.map((a) => ({
            id: `${a.area} ${a.placed}`,
            cells: [<>{a.area}{!a.placed && <span className="small muted"> (by filed name)</span>}</>, n(a.full), n(a.register), n(a.held)],
          }))}
          foot={<tfoot role="rowgroup"><tr role="row"><th scope="row" role="rowheader">All</th><td role="cell" className="cell-number">{n(total.full)}</td><td role="cell" className="cell-number">{n(total.register)}</td><td role="cell" className="cell-number">{n(total.held)}</td></tr></tfoot>} />
      </section>
    </>
  );
}
