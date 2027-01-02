import type { Metadata } from "next";
import Link from "next/link";
import { actionName, LABELS } from "@/lib/admin/labels";
import type { FieldChange } from "@/lib/admin/save";
import { activity, activityFilters, type AuditRow } from "@/lib/admin/staff";
import { readSize } from "@/lib/admin/table";
import { Changes } from "../_ui/Changes";
import { DataTable, type TableColumn } from "../_ui/DataTable";
import { Filters } from "../_ui/Filters";
import { gate, one, pageNumber, when, type Search } from "../_ui/gate";
import { Pager } from "../_ui/Pager";

export const metadata: Metadata = { title: "Activity" };

const PATH = "/admin/activity";
const COLUMNS: TableColumn[] = [{ key: "when", label: "When" }, { key: "who", label: "Who" }, { key: "action", label: "Action" }, { key: "on", label: "On" }, { key: "detail", label: "Detail" }];
/** A real day, or nothing. */
const aDay = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(`${v}T00:00:00Z`).toJSON()?.startsWith(v) ? v : "");

/** What staff did, newest first. Entries cannot be changed or removed. */
export default async function ActivityPage({ searchParams }: { searchParams: Search }) {
  const { refused } = await gate("admin");
  if (refused) return refused;
  const params = await searchParams;
  const values = { who: one(params.who), action: one(params.action), from: aDay(one(params.from)), to: aDay(one(params.to)) };
  const size = readSize(one(params.size));
  const [{ rows, total, page }, options] = await Promise.all([activity(values, pageNumber(params.page), size), activityFilters()]);
  const keep = { size: String(size) };
  return (
    <>
      <p>What staff did, newest first. Entries cannot be changed or removed.</p>
      <Filters path={PATH} values={values} keep={keep} fields={[
        { name: "who", label: "Person", any: "Everyone", options: options.people.map((v) => [v, v] as const) },
        { name: "action", label: "Action", any: "All", options: options.actions.map((v) => [v, actionName(v)] as const) },
        { name: "from", label: "From", type: "date" },
        { name: "to", label: "To", type: "date" },
      ]} />
      <DataTable label="Activity" columns={COLUMNS} empty={<p><b>Nothing matches.</b></p>}
        rows={rows.map((r) => ({ id: String(r.id), cells: [when(r.at), r.who, actionName(r.action), <Target key="on" value={r.target} />, <Detail key="detail" row={r} />] }))} />
      <Pager path={PATH} params={{ ...values, ...keep }} page={page} size={size} total={total} sizes />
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
      {other.length > 0 && <div className="small">{other.map(([k, v]) => `${k.replaceAll("_", " ")}: ${typeof v === "object" ? JSON.stringify(v) : v}`).join(", ").slice(0, 400)}</div>}
      {Array.isArray(changes) && <Changes list={changes} labels={LABELS} />}
    </>
  );
}
