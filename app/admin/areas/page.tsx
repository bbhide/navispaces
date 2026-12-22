import type { Metadata } from "next";
import Link from "next/link";
import { listAreas } from "@/lib/admin/areas";
import { gate } from "../_ui/gate";

export const metadata: Metadata = { title: "Areas" };

export default async function AreasPage() {
  const { refused } = await gate("data");
  if (refused) return refused;
  const areas = await listAreas();
  return (
    <>
      <h1>Areas</h1>
      <div className="admin-scroll desk-foot">
        <table className="admin-table">
          <thead><tr><th scope="col">Area</th><th scope="col">Public</th><th scope="col">Boundary</th><th scope="col">Projects</th></tr></thead>
          <tbody>
            {areas.map((a) => (
              <tr key={a.slug}>
                <td><Link href={`/admin/areas/${a.slug}`} prefetch={false}><b>{a.name}</b></Link></td>
                <td><span className={a.published ? "tag tag-ok" : "tag"}>{a.published ? "Public" : "Not public"}</span></td>
                <td>{!a.boundary ? "None" : a.boundary_status === "confirmed" ? "Confirmed" : "To be confirmed"}</td>
                <td><Link href={`/admin/projects?area=${a.slug}`} prefetch={false}>{a.projects}</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
