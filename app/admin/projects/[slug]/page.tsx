import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { Fragment } from "react";
import { statusText } from "@/lib/admin/bulk";
import { today } from "@/lib/admin/fields";
import { actionName, LABELS, REASON_NAMES, TIER_NAMES } from "@/lib/admin/labels";
import { projectExtras, projectHistory, STATUSES } from "@/lib/admin/projects";
import { adminProject, type AdminProject } from "@/lib/catalog";
import { q } from "@/lib/db";
import { day, month, price, rupees, statusLabel } from "@/lib/format";
import { adminNodes } from "@/lib/nodes";
import { promotersOf, type Reason, type ReasonCode } from "@/lib/publish";
import { Changes } from "../../_ui/Changes";
import { gate, when } from "../../_ui/gate";
import { Icon } from "../../_ui/Icon";
import { Pictures } from "../../_ui/Pictures";
import { PositionForm } from "../../_ui/PositionForm";
import { RowsForm } from "../../_ui/RowsForm";
import { SaveButton, SaveForm } from "../../_ui/SaveForm";
import { Tabs } from "../../_ui/Tabs";

export const metadata: Metadata = { title: "Edit a project" };

const TABS = { overview: "Overview", facts: "Facts", prices: "Flats and prices", pictures: "Pictures", position: "Position", registrations: "Registrations", history: "History" };
type TabId = keyof typeof TABS;

/** The tab where each thing that stops a project being public is put right. */
const FIX: Record<ReasonCode, TabId> = {
  held: "overview", facts: "facts", developer: "facts", node: "overview", position: "position", rera: "registrations", qr: "registrations",
  "price-source": "prices", costs: "prices", flats: "prices", "last-checked": "prices", "future-check": "prices", "unchecked-45-days": "prices",
};

/** A Register page is dated by the import and its prices are the register's, so staff put those right by importing again. */
function fix(r: Reason, tier: AdminProject["tier"]): { href: string; name: string } {
  if (tier === "register" && FIX[r.code] === "prices") return { href: "/admin/imports", name: "Imports" };
  // The number of floors is part of the cost sheet and a fact about the building. It is entered once, as a fact.
  const tab = r.code === "costs" && r.text.includes("enter floors") ? "facts" : FIX[r.code];
  return { href: `#${tab}`, name: TABS[tab] };
}

/** The rules a page of this tier answers to, in the order they are checked. */
function rules(p: AdminProject): ReasonCode[] {
  const price: ReasonCode[] = p.tier === "full" || (p.tier === "register" && p.registeredPrices.length) ? ["price-source"] : [];
  return ["facts", "developer", "node", "position", "rera", "qr", ...price, ...(p.tier === "full" ? (["costs", "flats"] as const) : []), "last-checked"];
}
const PASSED: Partial<Record<ReasonCode, string>> = { facts: "Name and status", position: "Position checked", "last-checked": "Checked in time" };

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
  const history = await projectHistory(p.id, [p.slug, ...x.aliases]);
  const api = `/api/admin/projects/${p.slug}`;
  const s = p.staff;
  const node = nodes.find((n) => n.slug === p.node);

  const failing = new Set(p.reasons.map((r) => r.code));
  if (failing.has("future-check") || failing.has("unchecked-45-days")) failing.add("last-checked");
  const passed = rules(p).filter((c) => !failing.has(c));
  const flagged = new Set(p.reasons.map((r) => fix(r, p.tier).href.slice(1)));
  const by = p.developer || promotersOf(p.phases).join(", ");

  const overview = (
    <>
      <section>
        <h2>At a glance</h2>
        <dl className="glance">
          <div><dt>Developer or promoter</dt><dd>{by || "Not given"}</dd></div>
          <div><dt>Status</dt><dd>{statusText(p) || "Not given"}</dd></div>
          <div><dt>Possession</dt><dd>{p.possession ? month(p.possession) : "Not given"}</dd></div>
          <div><dt>Homes</dt><dd>{p.units ? p.units.toLocaleString("en-IN") : "Not given"}</dd></div>
          <div><dt>Asking rate</dt><dd>{s?.rate_per_sqft ? `${rupees(s.rate_per_sqft)} per sq ft` : "None"}</dd></div>
          <div><dt>Last checked</dt><dd>{p.lastChecked ? day(p.lastChecked) : "Never"}</dd></div>
          <div><dt>Registrations</dt><dd>{x.phases.length}</dd></div>
          <div><dt>Pictures</dt><dd>{p.media.length}</dd></div>
        </dl>
      </section>
      <section>
        <h2>Tier</h2>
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
      </section>
      <section>
        <h2>Area</h2>
        <SaveForm url={`${api}/area`} method="PUT" label="Save area" version={p.node}>
          <div className="admin-grid">
            <label className="field">Filed under
              <select name="node" defaultValue={p.node}><option value="">None</option>{nodes.map((n) => <option key={n.slug} value={n.slug}>{n.name}{n.published ? "" : " (not public)"}</option>)}</select>
            </label>
          </div>
        </SaveForm>
      </section>
      <section>
        <h2>Address</h2>
        <p>Now /projects/{p.slug}. After a change the old address keeps leading here.{x.aliases.length > 0 && ` Old addresses: ${x.aliases.join(", ")}.`}</p>
        <SaveForm url={`${api}/address`} label="Change address" go="/admin/projects/" version={p.slug}>
          <div className="admin-grid"><label className="field">New address<input type="text" name="slug" defaultValue={p.slug} required maxLength={100} /></label></div>
        </SaveForm>
      </section>
    </>
  );
  const facts = (
    <section>
      <h2>Facts</h2>
      <p>What you enter here is shown in place of the MahaRERA value. Empty a box to go back to MahaRERA&apos;s.</p>
      <Facts p={p} url={`${api}/facts`} />
    </section>
  );
  const prices = (
    <>
      <section>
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
      <section>
        <h2>Flats</h2>
        <p>Flats on sale, with the price on a low floor. Use 0 BHK for a studio. To change prices with a date and a source, use Record a price change.</p>
        <RowsForm url={`${api}/flats`} label="Save flats" add="Add a flat"
          columns={[{ key: "bhk", label: "BHK" }, { key: "carpet", label: "Carpet, sq ft" }, { key: "price", label: "Price, rupees" }, { key: "rent", label: "Expected rent a month" }]}
          rows={x.configs.map((c) => ({ ...c }))} />
        <Mix p={p} />
      </section>
      <section>
        <h2>Cost sheet</h2>
        <p>A Full page works out an all-in cost from these, so it needs every one. Enter 0 where there is no charge.</p>
        <SaveForm url={`${api}/facts`} method="PATCH" label="Save cost sheet" version={s?.price_source ?? ""}>
          <div className="admin-grid">
            <Box name="price_source" label="Price source" value={s?.price_source} />
            <Box name="floor_rise" label="Floor rise, rupees per sq ft a floor" value={s?.floor_rise} />
            <Box name="floor_rise_from" label="First floor with a rise" value={s?.floor_rise_from} hint="Not needed if the floor rise is 0." />
            <Box name="parking" label="Parking, rupees" value={s?.parking} />
            <Box name="other_charges" label="Other charges, rupees" value={s?.other_charges} />
            <Box name="maintenance_per_sqft" label="Maintenance, rupees per sq ft a month" value={s?.maintenance_per_sqft} />
          </div>
        </SaveForm>
      </section>
    </>
  );
  const pictures = (
    <section>
      <h2>Pictures</h2>
      <Pictures url={`${api}/media`} media={p.media} />
    </section>
  );
  const position = (
    <section>
      <h2>Position</h2>
      <p>
        {p.positionChecked ? `Checked${x.position.position_checked_by ? ` by ${x.position.position_checked_by}` : ""}${x.position.position_checked_at ? ` on ${when(x.position.position_checked_at)}` : ""}.` : "Not checked yet."}
        {" "}MahaRERA&apos;s position: {p.register?.lat != null && p.register.lon != null ? `${p.register.lat}, ${p.register.lon}, worked out from an address and not exact.` : "none."}
        {" "}Click the map or drag the pin to the project&apos;s site.
      </p>
      <PositionForm url={`${api}/position`} lat={p.lat} lon={p.lon} checked={p.positionChecked}
        centre={node ?? { lat: 19.02, lon: 73.06 }} />
    </section>
  );
  const registrations = (
    <section>
      <h2>MahaRERA registrations</h2>
      <p>Each needs a number and the address its QR code opens. Leave the name or QR address empty to use MahaRERA&apos;s, shown in grey.</p>
      <RowsForm url={`${api}/registrations`} label="Save registrations" add="Add a registration" lockedKey="rera_no"
        columns={[{ key: "rera_no", label: "Number" }, { key: "name", label: "Phase name" }, { key: "qr_url", label: "QR code address" }]}
        rows={x.phases.map((h) => ({ id: h.id, rera_no: h.rera_no, name: h.name, qr_url: h.qr_url, locked: h.filed }))} />
      {x.phases.some((h) => h.filed_name || h.filed_qr) && (
        <ul className="small muted">{x.phases.filter((h) => h.filed_name || h.filed_qr).map((h) => <li key={h.id}>MahaRERA&apos;s for {h.rera_no}: {[h.filed_name, h.filed_qr].filter(Boolean).join(", ")}</li>)}</ul>
      )}
    </section>
  );
  const past = (
    <section>
      <h2>History</h2>
      {history.length ? (
        <ol className="feed">
          {history.map((h) => (
            <li key={h.key}><p><b>{actionName(h.action)}</b> <span className="small muted">{h.who}, {when(h.at)}</span></p>{h.changes.length > 0 && <Changes list={h.changes} labels={LABELS} />}</li>
          ))}
        </ol>
      ) : <p className="muted">Nothing has been changed since it was added.</p>}
    </section>
  );
  const panels: Record<TabId, React.ReactNode> = { overview, facts, prices, pictures, position, registrations, history: past };

  // Keyed, so that what was typed for one project never stays on screen for another.
  return (
    <Fragment key={p.id}>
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
      <div className="editor">
        <aside className={p.reasons.length ? "window is-closed checklist" : "window checklist"} aria-label="What publishing needs">
          {p.reasons.length > 0 ? (
            <>
              <h2>{p.published ? "It is switched on, but hidden until these are put right" : "Before this can be published"}</h2>
              <ul>{p.reasons.map((r) => { const at = fix(r, p.tier); return <li key={r.text}>{r.text} <a href={at.href}>{at.name}</a></li>; })}</ul>
              {p.tier === "held" && <p className="small">A Full page also needs its cost sheet and flats. Choose the tier to see what is missing for it.</p>}
            </>
          ) : <><h2>Nothing is missing</h2><p>{p.isPublic ? "This page is public." : "It can be published."}</p></>}
          {passed.length > 0 && (
            <details open={!p.reasons.length}>
              <summary>{passed.length} done</summary>
              <ol>{passed.map((c) => <li key={c}><Icon name="tick" size={16} />{PASSED[c] ?? REASON_NAMES[c]}</li>)}</ol>
            </details>
          )}
        </aside>
        <Tabs label="Parts of this project" tabs={(Object.keys(TABS) as TabId[]).map((id) => ({ id, name: TABS[id], flag: flagged.has(id), panel: panels[id] }))} />
      </div>
    </Fragment>
  );
}

function Box({ name, label, value, hint }: { name: string; label: string; value: string | number | null | undefined; hint?: React.ReactNode }) {
  return <label className="field">{label}<input type="text" name={name} defaultValue={value ?? ""} />{hint && <span className="small">{hint}</span>}</label>;
}

function Facts({ p, url }: { p: AdminProject; url: string }) {
  const { staff: s, register: r } = p;
  const filed = (v: string | number | null | undefined) => `MahaRERA: ${v ?? "not given"}`;
  return (
    <SaveForm url={url} method="PATCH" label="Save facts">
      <div className="admin-grid">
        <Box name="name" label="Name" value={s?.name} hint={filed(r?.name)} />
        <Box name="developer" label="Developer" value={s?.developer} hint={filed(r?.developer)} />
        <label className="field">Status
          <select name="status" defaultValue={s?.status ?? ""}><option value="">Use MahaRERA&apos;s</option>{STATUSES.map((v) => <option key={v} value={v}>{statusLabel(v)}</option>)}</select>
          <span className="small">{filed(r?.status && statusLabel(r.status))}</span>
        </label>
        <label className="field">Possession<input type="month" name="possession" defaultValue={s?.possession?.slice(0, 7) ?? ""} /><span className="small">{filed(r?.possession && month(r.possession.slice(0, 7)))}</span></label>
        <Box name="towers" label="Towers" value={s?.towers} hint={filed(r?.towers)} />
        <Box name="floors" label="Floors" value={s?.floors} hint={filed(r?.floors)} />
        <Box name="units" label="Homes" value={s?.units} hint={filed(r?.units)} />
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
