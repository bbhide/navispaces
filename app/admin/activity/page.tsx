import type { Metadata } from "next";
import Link from "next/link";
import { LABELS } from "@/lib/admin/labels";
import type { FieldChange } from "@/lib/admin/save";
import { activity, ACTIVITY_PAGE, activityFilters, type AuditRow } from "@/lib/admin/staff";
import { Changes } from "../_ui/Changes";
import { gate, one, pageNumber, when } from "../_ui/gate";
import { Pager } from "../_ui/Pager";

export const metadata: Metadata = { title: "Activity" };

const words = (action: string) => action.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());

/** What staff did, newest first. Entries cannot be changed or removed. */
export default async function ActivityPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { refused } = await gate("admin");
  if (refused) return refused;
  const params = await searchParams;
  const [who, action, page] = [one(params.who), one(params.action), pageNumber(params.page)];
  const [rows, options] = await Promise.all([activity({ who, action, page }), activityFilters()]);
  return (
    <>
      <h1>Activity</h1>
      <form className="admin-filters">
        <label className="field">Person<select name="who" defaultValue={who}><option value="">Everyone</option>{options.people.map((v) => <option key={v}>{v}</option>)}</select></label>
        <label className="field">Action<select name="action" defaultValue={action}><option value="">All</option>{options.actions.map((v) => <option key={v} value={v}>{words(v)}</option>)}</select></label>
        <button className="btn btn-quiet btn-small">Show</button>
      </form>
      <div className="admin-scroll" tabIndex={0} role="region" aria-label="Table, scrolls sideways">
        <table className="admin-table">
          <thead><tr><th scope="col">When</th><th scope="col">Who</th><th scope="col">Action</th><th scope="col">On</th><th scope="col">Detail</th></tr></thead>
          <tbody>
            {rows.slice(0, ACTIVITY_PAGE).map((r) => (
              <tr key={r.id}><td>{when(r.at)}</td><td>{r.who}</td><td>{words(r.action)}</td><td><Target value={r.target} /></td><td><Detail row={r} /></td></tr>
            ))}
            {!rows.length && <tr><td colSpan={5}>Nothing matches.</td></tr>}
          </tbody>
        </table>
      </div>
      <Pager path="/admin/activity" filters={{ who, action }} page={page} more={rows.length > ACTIVITY_PAGE} />
    </>
  );
}

function Target({ value }: { value: string | null }) {
  const [, kind, id] = /^(\w+):(.+)$/.exec(value ?? "") ?? [];
  if (kind === "project") return <Link href={`/admin/projects/${id}`} prefetch={false}>{id}</Link>;
  if (kind === "area") return <Link href={`/admin/areas/${id}`} prefetch={false}>{id}</Link>;
  return <>{value}</>;
}

function Detail({ row }: { row: AuditRow }) {
  if (!row.detail) return null;
  const { changes, ...rest } = row.detail as { changes?: FieldChange[] } & Record<string, unknown>;
  const other = Object.entries(rest).filter(([, v]) => v !== null && v !== undefined);
  return (
    <>
      {other.length > 0 && <div className="small">{other.map(([k, v]) => `${k.replaceAll("_", " ")}: ${typeof v === "object" ? JSON.stringify(v) : v}`).join(" · ").slice(0, 400)}</div>}
      {Array.isArray(changes) && <Changes list={changes} labels={LABELS} />}
    </>
  );
}
