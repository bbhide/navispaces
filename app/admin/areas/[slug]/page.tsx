import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { areaDots, getArea, listAreas, misfiled } from "@/lib/admin/areas";
import { gate } from "../../_ui/gate";
import { SaveButton, SaveForm } from "../../_ui/SaveForm";
import { OutlineEditor } from "./OutlineEditor";
import "../areas.css";

export const metadata: Metadata = { title: "Edit an area" };

export default async function AreaPage({ params }: { params: Promise<{ slug: string }> }) {
  const { refused } = await gate("data");
  if (refused) return refused;
  const area = await getArea((await params).slug);
  if (!area) notFound();
  const [wrong, { dots, unplaced }, all] = await Promise.all([misfiled(area), areaDots(area.slug), listAreas()]);
  const others = all.flatMap((a) => (a.slug !== area.slug && a.boundary && a.boundary_status === "confirmed" ? [{ name: a.name, boundary: a.boundary }] : []));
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
        {area.centre_approximate && <p>The centre is approximate. Saving an outline replaces it with the middle of the outline.</p>}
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
          {!area.boundary ? "No outline yet." : confirmed ? "This outline is confirmed." : "This outline is a draft and is not used yet. Look at it on the map, then save it."}
          {" "}Saving an outline works out at once which imported positions can be trusted. Nothing is accepted until you say so in <Link href="/admin/review" prefetch={false}>position review</Link>.
        </p>
        {area.boundary && !confirmed && area.boundary_source === "draft-voronoi" && (
          <p className="outline-warn">Drawn automatically from area centres. Check every edge before confirming.</p>
        )}
        {area.boundary && (area.boundary_source === "osm" || area.boundary_source === "draft-voronoi") && (
          <p className="small">Made with data from OpenStreetMap. © OpenStreetMap contributors, Open Database Licence.</p>
        )}
        <OutlineEditor key={area.slug} url={url} slug={area.slug} name={area.name} boundary={area.boundary} confirmed={confirmed}
          centre={{ lat: area.lat, lon: area.lon }} dots={dots} unplaced={unplaced} others={others} />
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
