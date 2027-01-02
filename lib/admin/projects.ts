import { z } from "zod";
import { audit } from "@/lib/audit";
import { adminProject } from "@/lib/catalog";
import { q, tx, type Query } from "@/lib/db";
import { inBoundary } from "@/lib/geo";
import { outlineFor, type Outline } from "@/lib/import/rules";
import type { Staff } from "@/lib/staff";
import type { Boundary, Tier } from "@/lib/types";
import { choice, date, monthOrDate, number, required, slugify, text, today } from "./fields";
import { Refusal } from "./http";
import { changeProject, refresh, type FieldChange, type Stored } from "./save";

type Who = Pick<Staff, "email">;

export const STATUSES = ["new-launch", "under-construction", "ready"] as const;
export const TIERS = ["full", "register", "held"] as const;

// What staff type.

const amenities = z.preprocess(
  (v) => (typeof v === "string" ? v.split(/[\n;,]/) : (v ?? [])),
  z.array(z.string().max(80, "Each amenity can be 80 letters at most."), { error: "Amenities must be a list." })
    .max(60, "List 60 amenities at most.").transform((list) => [...new Set(list.map((a) => a.trim()).filter(Boolean))]),
);
const tick = z.preprocess((v) => v === true || v === "on" || v === "yes", z.boolean());

/** The staff-owned facts, by column of project_staff. The asking rate is not here: it changes only by a price change. */
export const factsBody = z.object({
  name: text("The name", 120),
  developer: text("The developer", 120),
  status: choice("The status", STATUSES),
  possession: monthOrDate("Possession"),
  towers: number("Towers", 1, 200),
  floors: number("Floors", 1, 150),
  units: number("Homes", 1, 50_000),
  floor_rise: number("Floor rise", 0, 10_000),
  floor_rise_from: number("The first floor with a rise", 0, 150),
  parking: number("Parking", 0, 1e8),
  other_charges: number("Other charges", 0, 1e8),
  maintenance_per_sqft: number("Maintenance", 0, 1000, false),
  amenities,
  description: text("The description", 5000),
  price_source: text("The price source", 300),
  tour3d: tick,
}).partial();
export type Facts = z.output<typeof factsBody>;
const FACT_COLUMNS = Object.keys(factsBody.shape) as (keyof Facts)[];

export const configsBody = z.array(z.object({
  id: number("The flat", 1, 2 ** 31 - 1).optional(),
  bhk: number("BHK", 0, 10).refine((v) => v !== null, "BHK is needed. Use 0 for a studio."),
  carpet: number("Carpet area", 100, 20_000, false).refine((v) => v !== null, "Carpet area is needed."),
  price: number("The price", 100_000, 2_000_000_000).refine((v) => v !== null, "The price is needed."),
  rent: number("Rent", 0, 10_000_000).optional(),
}), { error: "Send a list of flats." }).max(60, "List 60 flats at most.");
type ConfigInput = z.output<typeof configsBody>;

const RERA = /^(P\d{11}|P[A-Z]\d{13})$/;
const reraNo = z.preprocess(
  (v) => (typeof v === "string" ? v.replace(/\s/g, "").toUpperCase() || null : v),
  z.string({ error: "A MahaRERA number must be text." })
    .regex(RERA, "That is not a MahaRERA number. It is P and 11 digits, or two letters and 13 digits, such as PR and 13 digits.").nullable(),
);
/** Where a register QR code may point. Anything else would send a buyer to a page that is not the government's. */
const qrUrl = z.preprocess(
  (v) => (typeof v === "string" ? v.trim() || null : v),
  z.string().max(500).refine((v) => {
    try {
      const u = new URL(v);
      return u.protocol === "https:" && u.hostname.endsWith(".gov.in") && !u.username;
    } catch {
      return false;
    }
  }, "The QR code address must start with https:// and be on a government site (.gov.in).").nullable(),
);
const phaseInput = z.object({
  id: number("The registration", 1, 2 ** 31 - 1).optional(),
  // A number already stored is sent back as it is, so only new ones are checked, in setPhases.
  rera_no: z.string().max(40).nullish(),
  name: text("The phase name", 80).optional(),
  qr_url: z.string().max(500).nullish(),
});
export const phasesBody = z.array(phaseInput, { error: "Send a list of registrations." }).max(60);
type PhaseInput = z.output<typeof phasesBody>[number];

const slugField = z.preprocess(
  (v) => (typeof v === "string" ? v.trim().toLowerCase() : v),
  z.string({ error: "The address is needed." }).max(100, "The address is too long.")
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "The address can hold small letters, digits and single hyphens."),
);
export const slugBody = z.object({ slug: slugField });

export const newProjectBody = z.object({
  name: required("The name", 120),
  developer: required("The developer", 120),
  node: text("The area", 60).optional(),
  status: choice("The status", STATUSES).optional(),
  slug: z.string().optional(),
  rera_no: reraNo.optional(),
  qr_url: qrUrl.optional(),
});

export const positionBody = z.object({
  lat: number("Latitude", 18, 20, false).refine((v) => v !== null, "Latitude is needed."),
  lon: number("Longitude", 72, 74, false).refine((v) => v !== null, "Longitude is needed."),
  checked: tick,
  /** Staff have seen that the pin is outside its area's outline, and where the project will go. */
  confirmed: tick.optional(),
});

export const tierBody = z.object({ tier: z.enum(TIERS, { error: "Choose a tier." }), reason: text("The reason", 300).optional() });
export const publishBody = z.object({ published: z.boolean({ error: "Say whether to publish." }) });
export const nodeBody = z.object({ node: text("The area", 60) });

export const priceBody = z.object({
  rate: number("The rate", 1000, 200_000).refine((v) => v !== null, "The rate is needed."),
  on_date: date("The date").optional(),
  source: required("The source", 300),
  note: text("The note", 500).optional(),
  /** New prices for flats, by their id. */
  prices: z.record(z.string(), number("A flat's price", 100_000, 2_000_000_000)).optional(),
  /** Corrects a price already recorded for that date. */
  replace: tick.optional(),
});

// Writes that work inside a transaction. The spreadsheet uses these too.

/** Saves the fields given; one left out is untouched, and a null clears staff's value so the register's shows again. */
export async function setFacts(run: Query, id: number, facts: Facts): Promise<void> {
  const columns = FACT_COLUMNS.filter((c) => facts[c] !== undefined);
  await run("insert into project_staff (project_id) values ($1) on conflict (project_id) do nothing", [id]);
  if (!columns.length) return;
  // The column names come from the schema above, never from the request.
  await run(
    `update project_staff set ${columns.map((c, i) => `${c} = $${i + 2}`).join(", ")} where project_id = $1`,
    [id, ...columns.map((c) => (c === "amenities" ? JSON.stringify(facts[c]) : facts[c]))],
  );
}

/** Makes the project's flats exactly this list, in this order. */
export async function setConfigs(run: Query, p: Stored, list: ConfigInput): Promise<void> {
  const seen = new Set<string>();
  for (const c of list) {
    if (c.id != null && !p.configs.some((x) => x.id === c.id)) throw new Refusal("One of these flats was removed by someone else. Reload the page.", 409);
    const key = `${c.bhk} ${c.carpet}`;
    if (seen.has(key)) throw new Refusal(`${c.bhk} BHK of ${c.carpet} sq ft is listed twice.`);
    seen.add(key);
  }
  await run("delete from configurations where project_id = $1 and not (id = any($2::int[]))", [p.id, list.flatMap((c) => c.id ?? [])]);
  for (const [sort, c] of list.entries()) {
    if (c.id != null)
      await run("update configurations set bhk = $3, carpet = $4, price = $5, rent = $6, sort = $7 where id = $1 and project_id = $2", [
        c.id, p.id, c.bhk, c.carpet, c.price, c.rent || null, sort,
      ]);
    else
      await run("insert into configurations (project_id, bhk, carpet, price, rent, sort) values ($1, $2, $3, $4, $5, $6)", [
        p.id, c.bhk, c.carpet, c.price, c.rent || null, sort,
      ]);
  }
}

export async function addPhase(run: Query, id: number, h: { rera_no: string; name?: string | null; qr_url?: string | null }): Promise<void> {
  const [taken] = await run<{ slug: string }>("select p.slug from phases h join projects p on p.id = h.project_id where h.rera_no = $1", [h.rera_no]);
  if (taken) throw new Refusal(`${h.rera_no} already belongs to ${taken.slug}.`, 409);
  await run(
    `insert into phases (project_id, rera_no, name, qr_url, sort)
     values ($1, $2, $3, $4, (select coalesce(max(sort) + 1, 0) from phases where project_id = $1))`,
    [id, h.rera_no, h.name ?? null, h.qr_url ?? null],
  );
}

/** Registrations the register has filled in keep their number and cannot be removed here; staff add a name and QR address. */
async function setPhases(run: Query, p: Stored, list: PhaseInput[]): Promise<void> {
  for (const old of p.phases) {
    if (list.some((h) => h.id === old.id)) continue;
    if (old.filed) throw new Refusal(`${old.rera_no ?? "This registration"} comes from the MahaRERA import, so it cannot be removed here.`);
    await run("delete from phases where id = $1", [old.id]);
  }
  for (const h of list) {
    const old = h.id == null ? undefined : p.phases.find((x) => x.id === h.id);
    if (h.id != null && !old) throw new Refusal("One of these registrations was removed by someone else. Reload the page.", 409);
    const typed = h.rera_no?.trim() || null;
    const number = typed === (old?.rera_no ?? null) ? typed : check(reraNo, typed);
    const qr = (h.qr_url?.trim() || null) === (old?.qr_url ?? null) ? (old?.qr_url ?? null) : check(qrUrl, h.qr_url);
    if (!old) {
      if (!number) throw new Refusal("A MahaRERA number is needed for each registration you add.");
      await addPhase(run, p.id, { rera_no: number, name: h.name, qr_url: qr });
      continue;
    }
    if (number !== old.rera_no) {
      if (old.filed) throw new Refusal(`${old.rera_no} comes from the MahaRERA import, so its number cannot be changed here.`);
      const [taken] = await run<{ slug: string }>("select p.slug from phases h join projects p on p.id = h.project_id where h.rera_no = $1", [number]);
      if (taken) throw new Refusal(`${number} already belongs to ${taken.slug}.`, 409);
    }
    await run("update phases set rera_no = $2, name = $3, qr_url = $4 where id = $1", [old.id, number, h.name ?? null, qr]);
  }
}

function check<S extends z.ZodType>(schema: S, v: unknown): z.output<S> {
  const r = schema.safeParse(v);
  if (!r.success) throw new Refusal(r.error.issues[0].message);
  return r.data;
}

export interface PriceInput {
  rate: number;
  onDate: string;
  source: string;
  note?: string | null;
  prices?: Record<string, number | null>;
  replace?: boolean;
  checkedOn?: string;
}

/**
 * A dated asking rate. The newest date is the current price; an older one only fills in the history, so it leaves
 * the current price and "last checked" alone. Returns whether it became the current price.
 */
export async function addPrice(run: Query, p: Stored, input: PriceInput): Promise<boolean> {
  const { rate, onDate, source, note = null, prices = {}, replace = false, checkedOn = today() } = input;
  if (onDate > today()) throw new Refusal("The date of a price cannot be in the future.");
  const [same] = await run<{ rate: number }>("select rate from price_points where project_id = $1 and on_date = $2::date", [p.id, onDate]);
  if (same && !replace)
    throw new Refusal(`A price is already recorded for ${onDate}. To correct it, use "Record a price change" on the project's page in admin and tick "Correct the price on this date".`, 409);
  await run(
    `insert into price_points (project_id, on_date, rate, source, note) values ($1, $2::date, $3, $4, $5)
     on conflict (project_id, on_date) do update set rate = excluded.rate, source = excluded.source, note = excluded.note`,
    [p.id, onDate, rate, source, note],
  );
  const [later] = await run("select 1 from price_points where project_id = $1 and on_date > $2::date limit 1", [p.id, onDate]);
  const flats = Object.entries(prices).filter((e): e is [string, number] => e[1] !== null);
  if (later) {
    if (flats.some(([id, price]) => p.configs.some((c) => c.id === Number(id) && c.price !== price)))
      throw new Refusal("There is a newer price than this date, so flat prices cannot be changed with it.");
    return false;
  }
  await run(
    `insert into project_staff (project_id, rate_per_sqft, price_source, last_checked) values ($1, $2, $3, $4::date)
     on conflict (project_id) do update set rate_per_sqft = excluded.rate_per_sqft, price_source = excluded.price_source, last_checked = excluded.last_checked`,
    [p.id, rate, source, checkedOn],
  );
  for (const [id, price] of flats) {
    const done = await run("update configurations set price = $3 where id = $1 and project_id = $2 returning id", [Number(id) || 0, p.id, price]);
    if (!done.length) throw new Refusal("One of these flats was removed by someone else. Reload the page.", 409);
  }
  return true;
}

/** Refuses an address in use, or one that still leads to another project. */
async function claimSlug(run: Query, slug: string, own?: number): Promise<void> {
  const [used] = await run<{ id: number }>("select id from projects where slug = $1", [slug]);
  if (used) throw new Refusal(`Another project already has the address "${slug}".`, 409);
  const [old] = await run<{ project_id: number; slug: string }>(
    "select a.project_id, p.slug from slug_aliases a join projects p on p.id = a.project_id where a.slug = $1", [slug]);
  if (old && old.project_id !== own) throw new Refusal(`"${slug}" is an old address of ${old.slug}, and still leads there.`, 409);
  if (old) await run("delete from slug_aliases where slug = $1", [slug]);
}

async function knownNode(run: Query, node: string): Promise<{ slug: string; boundary: Boundary | null }> {
  const [row] = await run<{ slug: string; boundary: Boundary | null }>("select slug, case when boundary_status = 'confirmed' then boundary end as boundary from nodes where slug = $1 or lower(name) = lower($1) order by slug = $1 desc limit 1", [node]);
  if (!row) throw new Refusal(`There is no area called "${node}".`);
  return row;
}

/** Files the project under an area, unless its checked position says otherwise. */
export async function setNode(run: Query, p: Stored, node: string | null): Promise<void> {
  const found = node === null ? null : await knownNode(run, node);
  if (found?.boundary && p.position_checked && p.lat !== null && p.lon !== null && !inBoundary({ lat: p.lat, lon: p.lon }, found.boundary))
    throw new Refusal("The project's checked position is outside that area's boundary. Correct the position or the boundary first.");
  // Also when it is the area it has: staff have now confirmed it, so the import must leave it alone.
  await run("update projects set node = $2, node_set_by = 'staff' where id = $1", [p.id, found?.slug ?? null]);
}

export interface NewProject {
  name: string;
  developer: string;
  node?: string | null;
  slug?: string;
  held_reason: string;
}

/** A new project starts held and unpublished. Its facts and registrations are added by the caller. */
export async function insertProject(run: Query, n: NewProject): Promise<number> {
  const node = n.node ? (await knownNode(run, n.node)).slug : null;
  const end = node && !slugify(n.name).endsWith(node) ? ` ${node}` : "";
  const slug = check(slugField, n.slug?.trim() || slugify(`${n.name}${end}`));
  await claimSlug(run, slug);
  const [{ id }] = await run<{ id: number }>(
    "insert into projects (slug, node, tier, held_reason) values ($1, $2, 'held', $3) returning id", [slug, node, n.held_reason]);
  await setFacts(run, id, { name: n.name, developer: n.developer });
  return id;
}

// What the routes call. Each is audited, logged and followed by a refresh of the public pages.

export async function createProject(staff: Who, input: z.output<typeof newProjectBody>): Promise<{ slug: string }> {
  const out = await tx(async (run) => {
    const id = await insertProject(run, { ...input, held_reason: "New. Choose a tier when its details are complete." });
    await setFacts(run, id, { status: input.status });
    if (input.rera_no) await addPhase(run, id, { rera_no: input.rera_no, qr_url: input.qr_url });
    const [{ slug, node }] = await run<{ slug: string; node: string | null }>("select slug, node from projects where id = $1", [id]);
    await audit(staff, "project_add", `project:${slug}`, { ...input }, run);
    return { slug, node };
  });
  await refresh([{ slugs: [out.slug], nodes: out.node ? [out.node] : [], open: false, visible: false }]);
  return { slug: out.slug };
}

export const saveFacts = (staff: Who, slug: string, facts: Facts) =>
  changeProject(staff, slug, "project_edit", (run, p) => setFacts(run, p.id, facts));

export const saveNode = (staff: Who, slug: string, node: string | null) =>
  changeProject(staff, slug, "project_area", (run, p) => setNode(run, p, node));

export const saveConfigs = (staff: Who, slug: string, list: ConfigInput) =>
  changeProject(staff, slug, "project_flats", (run, p) => setConfigs(run, p, list));

export const savePhases = (staff: Who, slug: string, list: PhaseInput[]) =>
  changeProject(staff, slug, "project_registrations", (run, p) => setPhases(run, p, list));

/** The pin. Ticking "position checked" records who and when, and files the project under the area the pin falls in.
 * One outside the confirmed outline of its area needs `confirmed`, because that can take the project off the public site.
 */
export function savePosition(staff: Who, slug: string, at: z.output<typeof positionBody>) {
  const detail: Record<string, unknown> = {}; // filled in by the work, and read by the audit after it
  return changeProject(staff, slug, "project_position", async (run, p) => {
    const point = { lat: at.lat!, lon: at.lon! };
    let node = p.node;
    if (at.checked) {
      const areas = await run<Outline & { name: string }>("select slug, name, boundary, true as confirmed from nodes where boundary is not null and boundary_status = 'confirmed' order by sort, slug");
      // Where outlines overlap, the smallest, as the import decides it.
      const inside = outlineFor(point, areas);
      // Outside the drawn boundary of its area, it is in no known area. Never guess the nearest.
      const own = areas.find((a) => a.slug === p.node);
      node = inside?.slug ?? (own ? null : p.node);
      if (own && !inBoundary(point, own.boundary!)) {
        if (!at.confirmed)
          throw new Refusal(`This pin is outside the outline of ${own.name}. Move the pin, or change the area first.`, 409, [],
            { confirm: { moveTo: areas.find((a) => a.slug === node)?.name ?? null } });
        detail.confirmed_outside_outline = own.name;
      }
    }
    const already = at.checked && p.position_checked && p.lat === point.lat && p.lon === point.lon;
    await run(
      `update projects set lat = $2, lon = $3, position_checked = $4, node = $5,
         position_checked_by = case when $6 then position_checked_by when $4 then $7 end,
         position_checked_at = case when $6 then position_checked_at when $4 then now() end
       where id = $1`,
      [p.id, point.lat, point.lon, at.checked, node, already, staff.email],
    );
    return { node };
  }, detail);
}

export async function setPublished(staff: Who, slug: string, published: boolean) {
  if (published) {
    const p = await adminProject(slug);
    if (!p) throw new Refusal("That project is not in the catalogue.", 404);
    if (p.reasons.length) throw new Refusal("This project cannot be published yet.", 409, p.reasons.map((r) => r.text));
  }
  return changeProject(staff, slug, published ? "project_publish" : "project_unpublish", (run, p) =>
    run("update projects set published = $2 where id = $1", [p.id, published]));
}

export async function setTier(staff: Who, slug: string, tier: Tier, reason?: string | null) {
  if (tier === "held" && !reason) throw new Refusal("Say why it is held. Other staff will see the reason.");
  return changeProject(staff, slug, "project_tier", (run, p) =>
    // Marked as staff's even when the import had already chosen the same tier, or a later import could change it.
    run("update projects set tier = $2, held_reason = $3, tier_set_by = 'staff' where id = $1", [p.id, tier, tier === "held" ? reason : null]));
}

export const changeSlug = (staff: Who, slug: string, next: string) =>
  changeProject(staff, slug, "project_address", async (run, p) => {
    if (next === p.slug) throw new Refusal("That is already its address.");
    await claimSlug(run, next, p.id);
    await run("update projects set slug = $2 where id = $1", [p.id, next]);
    await run("insert into slug_aliases (slug, project_id) values ($1, $2)", [p.slug, p.id]);
  });

export function recordPrice(staff: Who, slug: string, b: z.output<typeof priceBody>) {
  const onDate = b.on_date ?? today();
  return changeProject(staff, slug, "price_change", (run, p) =>
    addPrice(run, p, { rate: b.rate!, onDate, source: b.source, note: b.note, prices: b.prices, replace: b.replace }),
  { on: onDate, rate: b.rate, source: b.source, note: b.note ?? null });
}

/** "Checked today, no change": moves the date and nothing else. */
export const checkedToday = (staff: Who, slug: string) =>
  changeProject(staff, slug, "price_checked", async (run, p) => {
    if (!p.staff?.rate_per_sqft) throw new Refusal("There is no asking price to check yet. Record a price first.");
    await run("update project_staff set last_checked = $2::date where project_id = $1", [p.id, today()]);
  });

// What the edit page reads beside adminProject().

export async function projectExtras(id: number) {
  const [[position], configs, phases, points, aliases] = await Promise.all([
    q<{ position_checked_by: string | null; position_checked_at: Date | null; lat: number | null; lon: number | null }>(
      "select position_checked_by, position_checked_at, lat, lon from projects where id = $1", [id]),
    q<{ id: number; bhk: number; carpet: number; price: number; rent: number | null }>(
      "select id, bhk, carpet, price, rent from configurations where project_id = $1 order by sort, id", [id]),
    q<{ id: number; rera_no: string | null; name: string | null; qr_url: string | null; filed: boolean; filed_name: string | null; filed_qr: string | null }>(
      `select h.id, h.rera_no, h.name, h.qr_url, f.phase_id is not null as filed, f.name as filed_name, f.qr_url as filed_qr
       from phases h left join phase_register f on f.phase_id = h.id where h.project_id = $1 order by h.sort, h.id`, [id]),
    q<{ on_date: string; rate: number; source: string; note: string | null }>(
      "select to_char(on_date, 'YYYY-MM-DD') as on_date, rate, source, note from price_points where project_id = $1 order by on_date desc", [id]),
    q<{ slug: string }>("select slug from slug_aliases where project_id = $1 order by created_at", [id]),
  ]);
  return { position, configs, phases, points, aliases: aliases.map((a) => a.slug) };
}

export interface HistoryRow { key: string; at: Date; who: string; action: string; changes: FieldChange[] }

/** The latest of what staff did to a project, under this address and its old ones, and of what the import changed. Newest first. */
export async function projectHistory(id: number, slugs: string[], limit = 50): Promise<HistoryRow[]> {
  const [staff, imported] = await Promise.all([
    q<{ id: number; who: string; action: string; detail: { changes?: FieldChange[] } | null; at: Date }>(
      "select id, who, action, detail, at from audit where target = any($1) order by at desc, id desc limit $2", [slugs.map((s) => `project:${s}`), limit]),
    q<{ id: number; field: string; old: string | null; new: string | null; at: Date }>(
      "select id, field, old, new, at from catalogue_changes where project_id = $1 and source = 'import' order by at desc, id desc limit $2", [id, limit]),
  ]);
  const rows: HistoryRow[] = staff.map((r) => ({ key: `s${r.id}`, at: r.at, who: r.who, action: r.action, changes: r.detail?.changes ?? [] }));
  // One run writes a line for each field at the same moment. Here they are one entry.
  const runs = new Map<number, HistoryRow>();
  for (const r of imported) {
    const run = runs.get(r.at.getTime()) ?? { key: `i${r.id}`, at: r.at, who: "MahaRERA import", action: "import", changes: [] };
    run.changes.push({ field: r.field, from: r.old, to: r.new });
    runs.set(r.at.getTime(), run);
  }
  return [...rows, ...runs.values()].sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, limit);
}
