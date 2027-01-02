import type { Metadata } from "next";
import Link from "next/link";
import { listAreas } from "@/lib/admin/areas";
import { trustedBatches } from "@/lib/import/review";
import { gate } from "../_ui/gate";

export const metadata: Metadata = { title: "Areas" };

export default async function AreasPage() {
  const { refused } = await gate("data");
  if (refused) return refused;
  const [areas, batches] = await Promise.all([listAreas(), trustedBatches()]);
  const ready = new Map(batches.map((b) => [b.slug, b.n]));
  return (
    <>
      <div className="admin-head">
        <h1>Areas</h1>
        <span>
          <Link className="btn btn-small" href="/admin/areas/map" prefetch={false}>All on one map</Link>{" "}
  <Link className="btn btn-small" href="/admin/areas/new" prefetch={false}>Add an area</Link>
        </span>
      </div>
      <p>An imported pin is trusted only inside an outline someone here has drawn or confirmed. Draw one for each area to bring its projects in.</p>
      <div className="admin-scroll desk-foot" tabIndex={0} role="region" aria-label="Table, scrolls sideways">
        <table className="admin-table">
          <thead><tr><th scope="col">Area</th><th scope="col">Public</th><th scope="col">Outline</th><th scope="col">Projects</th><th scope="col">Ready to accept</th></tr></thead>
          <tbody>
            {areas.map((a) => (
              <tr key={a.slug}>
                <td><Link href={`/admin/areas/${a.slug}`} prefetch={false}><b>{a.name}</b></Link></td>
                <td><span className={a.published ? "tag tag-ok" : "tag"}>{a.published ? "Public" : "Not public"}</span></td>
                <td>{!a.boundary ? "None" : a.boundary_status === "confirmed" ? "Confirmed" : a.boundary_source === "draft-voronoi" ? "Automatic draft, not used" : "Draft, not used"}</td>
                <td><Link href={`/admin/projects?area=${a.slug}`} prefetch={false}>{a.projects}</Link></td>
                <td>{ready.has(a.slug) && <Link href={`/admin/review?area=${a.slug}`} prefetch={false}>{ready.get(a.slug)!.toLocaleString("en-IN")}</Link>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
