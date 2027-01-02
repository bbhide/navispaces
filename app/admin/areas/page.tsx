import type { Metadata } from "next";
import Link from "next/link";
import { listAreas } from "@/lib/admin/areas";
import { trustedBatches } from "@/lib/import/review";
import { DataTable, type TableColumn } from "../_ui/DataTable";
import { Filters } from "../_ui/Filters";
import { gate, one, type Search } from "../_ui/gate";
import { Icon } from "../_ui/Icon";

export const metadata: Metadata = { title: "Areas" };

const COLUMNS: TableColumn[] = [
  { key: "name", label: "Area", sort: "name" }, { key: "public", label: "Public" }, { key: "outline", label: "Outline" },
  { key: "projects", label: "Projects", sort: "projects", number: true }, { key: "ready", label: "Ready to accept", number: true },
];

export default async function AreasPage({ searchParams }: { searchParams: Search }) {
  const { refused } = await gate("data");
  if (refused) return refused;
  const params = await searchParams;
  const values = { search: one(params.search).slice(0, 60), outline: one(params.outline) };
  const sort = /^-?(name|projects)$/.test(one(params.sort)) ? one(params.sort) : "";
  const [areas, batches] = await Promise.all([listAreas(), trustedBatches()]);
  const ready = new Map(batches.map((b) => [b.slug, b.n]));
  const outline = (a: (typeof areas)[number]) => (!a.boundary ? "none" : a.boundary_status);
  const rows = areas.filter((a) => a.name.toLowerCase().includes(values.search.toLowerCase()) && (!values.outline || outline(a) === values.outline));
  // Without a choice, in the order they are kept in.
  if (sort) rows.sort((a, b) => (sort.endsWith("name") ? a.name.localeCompare(b.name) : a.projects - b.projects) * (sort.startsWith("-") ? -1 : 1));

  return (
    <>
      <div className="admin-head">
        <p>An imported pin is trusted only inside an outline someone here has drawn or confirmed. Draw one for each area to bring its projects in.</p>
        <div className="admin-actions">
          <Link className="btn btn-small btn-quiet" href="/admin/areas/map" prefetch={false}>All on one map</Link>
          <Link className="btn btn-small" href="/admin/areas/new" prefetch={false}><Icon name="plus" size={18} />Add an area</Link>
        </div>
      </div>
      <Filters path="/admin/areas" values={values} keep={{ sort }} fields={[
        { name: "search", label: "Search", type: "search", placeholder: "Name of an area" },
        { name: "outline", label: "Outline", any: "All", options: [["confirmed", "Confirmed"], ["draft", "Draft"], ["none", "None"]] },
      ]} />
      <DataTable label="Areas" columns={COLUMNS} order={{ path: "/admin/areas", params: { ...values, sort }, usual: "" }}
        empty={<><p><b>No areas match.</b></p><p><Link href="/admin/areas" prefetch={false}>See every area</Link></p></>}
        rows={rows.map((a) => ({
          id: a.slug,
          cells: [
            <Link key="name" href={`/admin/areas/${a.slug}`} prefetch={false}><b>{a.name}</b></Link>,
            <span key="public" className={a.published ? "tag tag-ok" : "tag"}>{a.published ? "Public" : "Not public"}</span>,
            !a.boundary ? "None" : a.boundary_status === "confirmed" ? "Confirmed" : a.boundary_source === "draft-voronoi" ? "Automatic draft, not used" : "Draft, not used",
            <Link key="projects" href={`/admin/projects?area=${a.slug}`} prefetch={false}>{a.projects.toLocaleString("en-IN")}</Link>,
            ready.has(a.slug) && <Link key="ready" href={`/admin/review?area=${a.slug}`} prefetch={false}>{ready.get(a.slug)!.toLocaleString("en-IN")}</Link>,
          ],
        }))} />
    </>
  );
}
