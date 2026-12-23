import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { Fragment } from "react";
import { today } from "@/lib/admin/fields";
import { projectExtras, STATUSES } from "@/lib/admin/projects";
import { adminProject, type AdminProject } from "@/lib/catalog";
import { q } from "@/lib/db";
import { day, month, price, rupees, statusLabel } from "@/lib/format";
import { adminNodes } from "@/lib/nodes";
import type { ReasonCode } from "@/lib/publish";
import { gate, TIER_NAMES, when } from "../../_ui/gate";
import { Pictures } from "../../_ui/Pictures";
import { PositionForm } from "../../_ui/PositionForm";
import { RowsForm } from "../../_ui/RowsForm";
import { SaveButton, SaveForm } from "../../_ui/SaveForm";

export const metadata: Metadata = { title: "Edit a project" };

const JUMPS = [["price", "Price"], ["facts", "Facts"], ["position", "Position"], ["registrations", "Registrations"], ["flats", "Flats"], ["pictures", "Pictures"], ["settings", "Tier and address"]];

/** Where on this page each thing that stops a project being public is put right. */
const FIX: Record<ReasonCode, string> = {
  held: "settings", facts: "facts", developer: "facts", node: "facts", position: "position", rera: "registrations", qr: "registrations",
  "price-source": "price", costs: "facts", flats: "flats", "last-checked": "price", "future-check": "price", "unchecked-45-days": "price",
};
const sectionName = new Map(JUMPS.map(([id, name]) => [id, name]));

/** A Register page is dated by the import and its prices are the register's, so staff put those right by importing again. */
function fix(code: ReasonCode, tier: AdminProject["tier"]): { href: string; name: string } {
  if (tier === "register" && FIX[code] === "price") return { href: "/admin/imports", name: "Imports" };
  return { href: `#${FIX[code]}`, name: sectionName.get(FIX[code])! };
}

export default async function ProjectPage({ params }: { params: Promise<{ slug: string }> }) {
  const { refused } = await gate("data");
  if (refused) return refused;
  const { slug } = await params;
  const p = await adminProject(slug);
  if (!p) {
    const [moved] = await q<{ slug: string }>("select p.slug from slug_aliases a join projects p on p.id = a.project_id where a.slug = $1", [slug]);
    if (moved) permanentRedirect(`/admin/projects/${moved.slug}`);
    notFound();
  }
  const [x, nodes] = await Promise.all([projectExtras(p.id), adminNodes()]);
  const api = `/api/admin/projects/${p.slug}`;
  const s = p.staff;
  const node = nodes.find((n) => n.slug === p.node);

  // Keyed, so that what was typed for one project never stays on screen for another.
  return (
    <Fragment key={p.id}>
      <p className="small"><Link href="/admin/projects">Projects</Link></p>
      <div className="admin-head">
        <div>
          <h1>{p.name || p.slug}</h1>
          <p className="admin-facts">
            <span className={p.isPublic ? "tag tag-ok" : "tag"}>{p.isPublic ? "Public" : "Not public"}</span>
            <span className="tag">{TIER_NAMES[p.tier]}</span>
            {p.sample && <span className="tag">Sample</span>}
            {p.stale && <span className="tag tag-stop">Last checked {p.daysUnchecked} days ago</span>}
            {p.isPublic && <a href={`/projects/${p.slug}`}>See the public page</a>}
          </p>
        </div>
        <SaveButton url={`${api}/publish`} body={{ published: !p.published }} label={p.published ? "Unpublish" : "Publish"} quiet={p.published}
          done={p.published ? "Unpublished." : "Published."} ask={p.published ? "Take this page off the public site?" : undefined} />
      </div>
      {p.reasons.length > 0 && (
        <div className="window is-closed">
          <h2>{p.published ? "It is switched on, but hidden until these are put right" : "Before this can be published"}</h2>
          <ul>{p.reasons.map((r) => { const at = fix(r.code, p.tier); return <li key={r.text}>{r.text} <a href={at.href}>{at.name}</a></li>; })}</ul>
          {p.tier === "held" && <p className="small">A Full page also needs its cost sheet and flats. Choose the tier to see what is missing for it.</p>}
        </div>
      )}
      <nav className="admin-jump" aria-label="On this page">{JUMPS.map(([id, name]) => <a key={id} href={`#${id}`}>{name}</a>)}</nav>

      <section id="price">
        <h2>Price</h2>
        <p>
          {s?.rate_per_sqft ? <>Asking rate now: <b>{rupees(s.rate_per_sqft)} per sq ft</b>. Source: {s.price_source || "none given"}. Last checked: {s.last_checked ? day(s.last_checked) : "never"}.</>
            : "No asking price has been recorded."}
          {p.tier === "register" && " A Register page shows registered prices only, so this price is not public."}
        </p>
        {s?.rate_per_sqft ? <SaveButton url={`${api}/checked`} label="Checked today, no change" quiet done="Marked as checked today." /> : null}
        <h3 className="desk-h">Record a price change</h3>
        <SaveForm url={`${api}/price`} label="Record price" done="Price recorded." version={JSON.stringify([x.points[0], x.configs])}>
          <div className="admin-grid">
            <label className="field">New rate, rupees per sq ft of carpet<input type="text" inputMode="numeric" name="rate" required /></label>
            <label className="field">Date of the price<input type="date" name="on_date" defaultValue={today()} max={today()} required /></label>
            <label className="field">Source<input type="text" name="source" required maxLength={300} placeholder="Cost sheet from the developer, with its date" /></label>
            <label className="field admin-wide">Note for staff<input type="text" name="note" maxLength={500} /></label>
            {x.configs.map((c) => (
              <label key={c.id} className="field">{c.bhk ? `${c.bhk} BHK` : "Studio"}, {c.carpet} sq ft. Price now {price(c.price)}
                <input type="text" inputMode="numeric" name={`prices.${c.id}`} defaultValue={c.price} />
              </label>
            ))}
          </div>
          <label className="admin-tick"><input type="checkbox" name="replace" /><span>Correct the price on this date, if one is already recorded.</span></label>
        </SaveForm>
        {x.points.length > 0 && (
          <details className="desk-foot">
            <summary>Price history ({x.points.length})</summary>
            <table className="admin-table">
              <thead><tr><th scope="col">Date</th><th scope="col">Rate</th><th scope="col">Source</th><th scope="col">Note</th></tr></thead>
              <tbody>{x.points.map((t) => <tr key={t.on_date}><td>{day(t.on_date)}</td><td>{rupees(t.rate)}</td><td>{t.source}</td><td>{t.note}</td></tr>)}</tbody>
            </table>
          </details>
        )}
      </section>

      <section id="facts">
        <h2>Facts</h2>
        <p>What you enter here is shown in place of the MahaRERA value. Empty a box to go back to MahaRERA&apos;s.</p>
        <Facts p={p} url={`${api}/facts`} />
        <h3 className="desk-h">Area</h3>
        <SaveForm url={`${api}/area`} method="PUT" label="Save area" version={p.node}>
          <div className="admin-grid">
            <label className="field">Filed under
              <select name="node" defaultValue={p.node}><option value="">None</option>{nodes.map((n) => <option key={n.slug} value={n.slug}>{n.name}{n.published ? "" : " (not public)"}</option>)}</select>
            </label>
          </div>
        </SaveForm>
      </section>

      <section id="position">
        <h2>Position</h2>
        <p>
          {p.positionChecked ? `Checked${x.position.position_checked_by ? ` by ${x.position.position_checked_by}` : ""}${x.position.position_checked_at ? ` on ${when(x.position.position_checked_at)}` : ""}.` : "Not checked yet."}
          {" "}MahaRERA&apos;s position: {p.register?.lat != null && p.register.lon != null ? `${p.register.lat}, ${p.register.lon}, worked out from an address and not exact.` : "none."}
          {" "}Click the map or drag the pin to the project&apos;s site.
        </p>
        <PositionForm url={`${api}/position`} lat={p.lat} lon={p.lon} checked={p.positionChecked}
          centre={node ?? { lat: 19.02, lon: 73.06 }} />
      </section>

      <section id="registrations">
        <h2>MahaRERA registrations</h2>
        <p>Each needs a number and the address its QR code opens. Leave the name or QR address empty to use MahaRERA&apos;s, shown in grey.</p>
        <RowsForm url={`${api}/registrations`} label="Save registrations" add="Add a registration" lockedKey="rera_no"
          columns={[{ key: "rera_no", label: "Number" }, { key: "name", label: "Phase name" }, { key: "qr_url", label: "QR code address" }]}
          rows={x.phases.map((h) => ({ id: h.id, rera_no: h.rera_no, name: h.name, qr_url: h.qr_url, locked: h.filed }))} />
        {x.phases.some((h) => h.filed_name || h.filed_qr) && (
          <ul className="small muted">{x.phases.filter((h) => h.filed_name || h.filed_qr).map((h) => <li key={h.id}>MahaRERA&apos;s for {h.rera_no}: {[h.filed_name, h.filed_qr].filter(Boolean).join(", ")}</li>)}</ul>
        )}
      </section>

      <section id="flats">
        <h2>Flats</h2>
        <p>Flats on sale, with the price on a low floor. Use 0 BHK for a studio. To change prices with a date and a source, use Record a price change.</p>
        <RowsForm url={`${api}/flats`} label="Save flats" add="Add a flat"
          columns={[{ key: "bhk", label: "BHK" }, { key: "carpet", label: "Carpet, sq ft" }, { key: "price", label: "Price, rupees" }, { key: "rent", label: "Expected rent a month" }]}
          rows={x.configs.map((c) => ({ ...c }))} />
        <Mix p={p} />
      </section>

      <section id="pictures">
        <h2>Pictures</h2>
        <Pictures url={`${api}/media`} media={p.media} />
      </section>

      <section id="settings">
        <h2>Tier and address</h2>
        <SaveForm url={`${api}/tier`} label="Change tier" version={`${p.tier} ${p.heldReason}`}>
          <div className="admin-grid">
            <label className="field">Tier
              <select name="tier" defaultValue={p.tier}>
                <option value="full">Full: prices and cost sheet</option>
                <option value="register">Register: MahaRERA facts only</option>
                <option value="held">Held: no public page</option>
              </select>
            </label>
            <label className="field">Reason, needed for Held<input type="text" name="reason" defaultValue={p.heldReason ?? ""} maxLength={300} /></label>
          </div>
        </SaveForm>
        <h3 className="desk-h">Address</h3>
        <p>Now /projects/{p.slug}. After a change the old address keeps leading here.{x.aliases.length > 0 && ` Old addresses: ${x.aliases.join(", ")}.`}</p>
        <SaveForm url={`${api}/address`} label="Change address" go="/admin/projects/" version={p.slug}>
          <div className="admin-grid"><label className="field">New address<input type="text" name="slug" defaultValue={p.slug} required maxLength={100} /></label></div>
        </SaveForm>
      </section>
    </Fragment>
  );
}

function Facts({ p, url }: { p: AdminProject; url: string }) {
  const { staff: s, register: r } = p;
  const filed = (v: string | number | null | undefined) => <span className="small">MahaRERA: {v ?? "not given"}</span>;
  const box = (name: string, label: string, value: string | number | null | undefined, hint?: React.ReactNode) => (
    <label className="field">{label}<input type="text" name={name} defaultValue={value ?? ""} />{hint}</label>
  );
  return (
    <SaveForm url={url} method="PATCH" label="Save facts">
      <div className="admin-grid">
        {box("name", "Name", s?.name, filed(r?.name))}
        {box("developer", "Developer", s?.developer, filed(r?.developer))}
        <label className="field">Status
          <select name="status" defaultValue={s?.status ?? ""}><option value="">Use MahaRERA&apos;s</option>{STATUSES.map((v) => <option key={v} value={v}>{statusLabel(v)}</option>)}</select>
          {filed(r?.status && statusLabel(r.status))}
        </label>
        <label className="field">Possession<input type="month" name="possession" defaultValue={s?.possession?.slice(0, 7) ?? ""} />{filed(r?.possession && month(r.possession.slice(0, 7)))}</label>
        {box("towers", "Towers", s?.towers, filed(r?.towers))}
        {box("floors", "Floors", s?.floors, filed(r?.floors))}
        {box("units", "Homes", s?.units, filed(r?.units))}
        {box("price_source", "Price source", s?.price_source)}
        {box("floor_rise", "Floor rise, rupees per sq ft a floor", s?.floor_rise)}
        {box("floor_rise_from", "First floor with a rise", s?.floor_rise_from, <span className="small">Not needed if the floor rise is 0. A Full page also needs floors, floor rise, parking, other charges and maintenance. Enter 0 for none.</span>)}
        {box("parking", "Parking, rupees", s?.parking)}
        {box("other_charges", "Other charges, rupees", s?.other_charges)}
        {box("maintenance_per_sqft", "Maintenance, rupees per sq ft a month", s?.maintenance_per_sqft)}
        <label className="field admin-wide">Amenities, one on each line<textarea name="amenities" rows={5} defaultValue={s?.amenities.join("\n") ?? ""} /></label>
        <label className="field admin-wide">Description<textarea name="description" rows={6} maxLength={5000} defaultValue={s?.description ?? ""} /></label>
      </div>
      <label className="admin-tick"><input type="checkbox" name="tour3d" defaultChecked={s?.tour3d ?? false} /><span>Show the 3D building tour. The developer pays for this.</span></label>
    </SaveForm>
  );
}

/** The unit mix as filed, to compare with the flats entered. */
function Mix({ p }: { p: AdminProject }) {
  const mix = p.phases.flatMap((h) => h.unitMix.map((m) => ({ ...m, phase: h.reraNo })));
  if (!mix.length) return null;
  return (
    <details className="desk-foot">
      <summary>Unit mix filed with MahaRERA ({mix.length})</summary>
      <table className="admin-table">
        <thead><tr><th scope="col">Registration</th><th scope="col">BHK</th><th scope="col">Carpet, sq ft</th><th scope="col">Homes</th><th scope="col">Sold</th></tr></thead>
        <tbody>{mix.map((m, i) => <tr key={i}><td>{m.phase}</td><td>{m.bhk}</td><td>{m.carpet}</td><td>{m.units}</td><td>{m.sold}</td></tr>)}</tbody>
      </table>
    </details>
  );
}
