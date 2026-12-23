import type { Metadata } from "next";
import Link from "next/link";
import { adminProjects } from "@/lib/catalog";
import { day } from "@/lib/format";
import { adminNodes } from "@/lib/nodes";
import type { Tier } from "@/lib/types";
import { gate, one, pageNumber, TIER_NAMES } from "../_ui/gate";
import { Pager } from "../_ui/Pager";

export const metadata: Metadata = { title: "Projects" };

const PAGE = 50;

export default async function ProjectsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { refused } = await gate("data");
  if (refused) return refused;
  const params = await searchParams;
  const [search, tier, area, page] = [one(params.search).slice(0, 100), one(params.tier), one(params.area), pageNumber(params.page)];
  const [found, nodes] = await Promise.all([
    adminProjects({ search, tier: tier in TIER_NAMES ? (tier as Tier) : undefined, node: area || undefined, limit: PAGE + 1, offset: (page - 1) * PAGE }),
    adminNodes(),
  ]);
  const rows = found.slice(0, PAGE);

  return (
    <>
      <div className="admin-head">
        <h1>Projects</h1>
        <Link href="/admin/projects/new" className="btn btn-small">Add a project</Link>
      </div>
      <form className="admin-filters">
        <label className="field">Search<input type="search" name="search" defaultValue={search} placeholder="Name, developer or MahaRERA number" /></label>
        <label className="field">Tier
          <select name="tier" defaultValue={tier}>
            <option value="">All</option>
            {Object.entries(TIER_NAMES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label className="field">Area
          <select name="area" defaultValue={area}>
            <option value="">All</option>
            {nodes.map((n) => <option key={n.slug} value={n.slug}>{n.name}</option>)}
          </select>
        </label>
        <button className="btn btn-quiet btn-small">Show</button>
      </form>
      <div className="admin-scroll" tabIndex={0} role="region" aria-label="Table, scrolls sideways">
        <table className="admin-table">
          <thead><tr><th scope="col">Project</th><th scope="col">Area</th><th scope="col">Tier</th><th scope="col">Public</th><th scope="col">Last checked</th></tr></thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id}>
                <td>
                  <Link href={`/admin/projects/${p.slug}`} prefetch={false}><b>{p.name || p.slug}</b></Link> {p.sample && <span className="tag">Sample</span>}
                  <div className="small muted">{p.developer || "No developer"}{p.reraNo && ` · ${p.reraNo}`}{p.phases.length > 1 && ` and ${p.phases.length - 1} more`}</div>
                </td>
                <td>{p.nodeName || "None"}</td>
                <td>{TIER_NAMES[p.tier]}</td>
                <td>
                  <span className={p.isPublic ? "tag tag-ok" : "tag"}>{p.isPublic ? "Public" : "Not public"}</span>
                  {!p.isPublic && <ul className="small">{!p.published && <li>Not switched on by staff.</li>}{p.reasons.map((r) => <li key={r.text}>{r.text}</li>)}</ul>}
                </td>
                <td>{p.lastChecked ? day(p.lastChecked) : "Never"}{p.stale && <div><span className="tag tag-stop">Check again</span></div>}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={5}>No projects match.</td></tr>}
          </tbody>
        </table>
      </div>
      <Pager path="/admin/projects" filters={{ search, tier, area }} page={page} more={found.length > PAGE} />
    </>
  );
}
