import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getArea, misfiled } from "@/lib/admin/areas";
import { BoundaryForm } from "../../_ui/BoundaryForm";
import { gate } from "../../_ui/gate";
import { SaveButton, SaveForm } from "../../_ui/SaveForm";

export const metadata: Metadata = { title: "Edit an area" };

export default async function AreaPage({ params }: { params: Promise<{ slug: string }> }) {
  const { refused } = await gate("data");
  if (refused) return refused;
  const area = await getArea((await params).slug);
  if (!area) notFound();
  const wrong = await misfiled(area);
  const url = `/api/admin/areas/${area.slug}`;
  const confirmed = area.boundary_status === "confirmed";
  return (
    <>
      <p className="small"><Link href="/admin/areas">Areas</Link></p>
      <div className="admin-head">
        <h1>{area.name} <span className={area.published ? "tag tag-ok" : "tag"}>{area.published ? "Public" : "Not public"}</span></h1>
        <SaveButton url={url} method="PATCH" body={{ published: !area.published }} label={area.published ? "Unpublish" : "Publish"} quiet={area.published}
          done={area.published ? "Unpublished." : "Published."} ask={area.published ? "Unpublish this area? Every project in it is hidden too." : undefined} />
      </div>
      <section>
        <h2>Name and centre</h2>
        {area.centre_approximate && <p>The centre is approximate. Confirming a boundary replaces it with the middle of the outline.</p>}
        <SaveForm url={url} method="PATCH" label="Save" version={`${area.name} ${area.lat} ${area.lon}`}>
          <div className="admin-grid">
            <label className="field">Name<input type="text" name="name" defaultValue={area.name} required maxLength={60} /></label>
            <label className="field">Latitude<input type="text" inputMode="decimal" name="lat" defaultValue={area.lat} required /></label>
            <label className="field">Longitude<input type="text" inputMode="decimal" name="lon" defaultValue={area.lon} required /></label>
          </div>
        </SaveForm>
      </section>
      <section>
        <h2>Boundary</h2>
        <p>
          {!area.boundary ? "No boundary yet." : confirmed ? "This boundary is confirmed." : "This boundary is a draft and is not used yet. Look at it on the map, then confirm it."}
          {" "}A project whose position has been checked is filed under the area it falls in.
        </p>
        <BoundaryForm key={area.slug} url={url} boundary={area.boundary} confirmed={confirmed} centre={{ lat: area.lat, lon: area.lon }} />
        {wrong.length > 0 && (
          <>
            <h3 className="desk-h">Projects that do not match this boundary</h3>
            <ul>{wrong.map((p) => <li key={p.slug}><Link href={`/admin/projects/${p.slug}`} prefetch={false}>{p.name}</Link>: {p.inside ? "inside it, but filed elsewhere" : "filed here, but outside it"}</li>)}</ul>
          </>
        )}
      </section>
    </>
  );
}
