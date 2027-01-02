import type { Metadata } from "next";
import Link from "next/link";
import { Fragment } from "react";
import { publicState, statusText } from "@/lib/admin/bulk";
import { PUBLIC_NAMES, REASON_NAMES, TIER_NAMES } from "@/lib/admin/labels";
import { projectFilter } from "@/lib/admin/project-filter";
import { STATUSES } from "@/lib/admin/projects";
import { readSize } from "@/lib/admin/table";
import { adminProjectsPage, developerNames, type AdminProject } from "@/lib/catalog";
import { day, statusLabel } from "@/lib/format";
import { adminNodes } from "@/lib/nodes";
import { HIDE_AFTER_DAYS, promotersOf, STALE_AFTER_DAYS } from "@/lib/publish";
import type { TableColumn } from "../_ui/DataTable";
import { Filters, type FilterField } from "../_ui/Filters";
import { gate, one, pageNumber, type Search } from "../_ui/gate";
import { Icon } from "../_ui/Icon";
import { Pager } from "../_ui/Pager";
import { ProjectsTable } from "./ProjectsTable";

export const metadata: Metadata = { title: "Projects" };

const PATH = "/admin/projects";
const COLUMNS: TableColumn[] = [
  { key: "name", label: "Project", sort: "name" },
  { key: "area", label: "Area", sort: "area" },
  { key: "tier", label: "Tier", sort: "tier" },
  { key: "status", label: "Status", sort: "status" },
  { key: "public", label: "Public" },
  { key: "pictures", label: "Pictures", number: true },
  { key: "checked", label: "Last checked", sort: "checked" },
];
const ORDERS = [["", "Name, A to Z"], ["-name", "Name, Z to A"], ["area", "Area"], ["tier", "Tier"], ["status", "Status"], ["checked", "Checked longest ago"], ["-checked", "Checked most recently"]] as const;

export default async function ProjectsPage({ searchParams }: { searchParams: Search }) {
  const { refused } = await gate("data");
  if (refused) return refused;
  const params = await searchParams;
  const { values, filter } = projectFilter((name) => one(params[name]));
  const size = readSize(one(params.size));
  const sort = filter.sort === "name" && !filter.desc ? "" : `${filter.desc ? "-" : ""}${filter.sort}`;
  const [{ rows, total, page }, nodes, developers] = await Promise.all([
    adminProjectsPage(filter, pageNumber(params.page), size), adminNodes(), developerNames(),
  ]);
  const keep = { sort, size: String(size) };
  const fields: FilterField[] = [
    { name: "search", label: "Search", type: "search", placeholder: "Name, developer or MahaRERA number" },
    { name: "area", label: "Area", any: "All", options: [["none", "No area"], ...nodes.map((n) => [n.slug, n.name] as const)] },
    { name: "tier", label: "Tier", any: "All", options: Object.entries(TIER_NAMES) },
    { name: "public", label: "Public", any: "All", options: Object.entries(PUBLIC_NAMES) },
    { name: "reason", label: "Blocked by", any: "Anything", options: Object.entries(REASON_NAMES) },
    { name: "status", label: "Status", any: "All", options: STATUSES.map((s) => [s, statusLabel(s)] as const) },
    { name: "pictures", label: "Pictures", any: "All", options: [["yes", "Has pictures"], ["no", "No pictures"]] },
    { name: "stale", label: "Last checked", any: "Any time", options: [["yes", `${STALE_AFTER_DAYS} days ago or more`], ["no", "More recently"]] },
    { name: "developer", label: "Developer or promoter", suggest: developers },
    { name: "sort", label: "Order", options: [...ORDERS], phone: true },
  ];
  const filtered = Object.values(values).some(Boolean);

  return (
    <>
      <div className="admin-head">
        <p>A page is hidden when nobody has checked it for {HIDE_AFTER_DAYS} days.</p>
        <Link href="/admin/projects/new" className="btn btn-small"><Icon name="plus" size={18} />Add a project</Link>
      </div>
      <Filters path={PATH} fields={fields} values={{ ...values, sort }} keep={keep} />
      {/* Changing a filter starts the choice again: what was chosen may no longer be in the list. */}
      <ProjectsTable key={JSON.stringify(values)} columns={COLUMNS} total={total} params={{ ...values, ...keep }} filters={values}
        areas={nodes.map((n) => ({ slug: n.slug, name: n.name }))}
        empty={filtered
          ? <><p><b>No projects match.</b></p><p>Take a filter off, or <Link href={PATH} prefetch={false}>see every project</Link>.</p></>
          : <><p><b>There are no projects yet.</b></p><p><Link href="/admin/projects/new">Add one</Link>, or bring many in by <Link href="/admin/spreadsheet">spreadsheet</Link> or <Link href="/admin/imports">import</Link>.</p></>}
        rows={rows.map((p) => ({ id: p.slug, name: p.name || p.slug, cells: cells(p).map((cell, i) => <Fragment key={COLUMNS[i].key}>{cell}</Fragment>) }))} />
      <Pager path={PATH} params={{ ...values, ...keep }} page={page} size={size} total={total} sizes />
    </>
  );
}

const TAG = { yes: "tag tag-ok", ready: "tag tag-ready", blocked: "tag tag-stop" };
const SHOWN = 2;

function cells(p: AdminProject) {
  const state = publicState(p);
  const more = p.reasons.length - SHOWN;
  const by = p.developer || promotersOf(p.phases).join(", ");
  return [
    <>
      <Link href={`/admin/projects/${p.slug}`} prefetch={false}><b>{p.name || p.slug}</b></Link> {p.sample && <span className="tag">Sample</span>}
      <div className="small muted">{by || "No developer"}</div>
      {p.reraNo && <div className="small muted">{p.reraNo}{p.phases.length > 1 && ` and ${p.phases.length - 1} more`}</div>}
    </>,
    p.nodeName || <span className="muted">None</span>,
    TIER_NAMES[p.tier],
    statusText(p) || <span className="muted">Not given</span>,
    <>
      <span className={TAG[state]}>{PUBLIC_NAMES[state]}</span>
      {p.reasons.length > 0 && (
        <ul className="small">
          {p.published && <li>Switched on, but hidden.</li>}
          {p.reasons.slice(0, SHOWN).map((r) => <li key={r.text}>{r.text}</li>)}
          {more > 0 && <li>{more} more</li>}
        </ul>
      )}
    </>,
    p.media.length || <span className="muted">None</span>,
    <>{p.lastChecked ? day(p.lastChecked) : "Never"}{p.stale && <div><span className="tag tag-stop">Check again</span></div>}</>,
  ];
}
