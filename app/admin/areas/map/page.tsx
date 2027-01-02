import type { Metadata } from "next";
import Link from "next/link";
import { areaDots, listAreas } from "@/lib/admin/areas";
import { gate } from "../../_ui/gate";
import { AllAreas } from "./AllAreas";

export const metadata: Metadata = { title: "All areas on one map" };

export default async function AreasMapPage() {
  const { refused } = await gate("data");
  if (refused) return refused;
  const [areas, { dots }] = await Promise.all([listAreas(), areaDots("")]);
  const drawn = areas.filter((a) => a.boundary);
  return (
    <>
      <div className="admin-head">
        <h1>All areas on one map</h1>
        <Link className="btn btn-small" href="/admin/areas" prefetch={false}>Back to the list</Link>
      </div>
      <p>
        Every outline, with each imported project as a dot. A project is filed under the area its dot falls in, so look at
        the edges. To move an edge, open the area from the list and redraw it. Dashed outlines are drafts and count for nothing yet.
      </p>
      <AllAreas
        areas={drawn.map((a) => ({ slug: a.slug, name: a.name, boundary: a.boundary!, draft: a.boundary_status !== "confirmed" }))}
        dots={dots.map((d) => [Number(d.lon.toFixed(5)), Number(d.lat.toFixed(5))])}
      />
    </>
  );
}
