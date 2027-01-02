import { revalidatePath } from "next/cache";
import { clampPage } from "./admin/table";
import { listNames } from "./compare";
import { q, tx, type Query } from "./db";
import { mayLoadSample } from "./embedded";
import { km } from "./geo";
import { cached, clearCached } from "./nodes";
import { mayShow, promotersOf, publishCheck, type Reason, type ReasonCode } from "./publish";
import type { Card, Config, Media, NearPlace, Phase, Place, Project, Status, Tier } from "./types";

/**
 * The catalogue. Everything the site shows about projects is read here, from the tables in
 * db/migrations/0010_catalogue.sql, whose header says who may write which table. In short:
 *
 *   projects            identity: slug, node, tier, held_reason, published, sample, checked position
 *   project_register    project_staff            one row each per project: the register's facts, and staff's own
 *   phases              phase_register           one per MahaRERA number, and what the register says of it
 *   register_configurations, registered_prices   the unit mix as filed, and what buyers paid (import only)
 *   configurations, price_points, media          flats and asking prices, dated rates, pictures (staff only)
 *   nodes, node_rates, places, project_connectivity, slug_aliases, catalogue_changes
 *
 * `merge` makes one Project of the two sides: staff's value where there is one, else the register's.
 *
 * Public reads return only projects that are switched on and pass lib/publish.ts. They come from a copy held in
 * this process for a minute. Pages built from it are cached by Next for a minute too, so a change made outside the
 * site (the import) shows by itself; a change made through it should call invalidateCatalogue() and shows at once.
 * The admin* reads return every project, straight from the database.
 */

export const LANDMARKS = {
  airport: { name: "Navi Mumbai International Airport", lat: 18.99139, lon: 73.06463 },
  setu: { name: "Atal Setu, Ulwe end", lat: 18.953, lon: 73.0167 },
};

/** The one-to-one tables as stored. Dates are YYYY-MM-DD. */
interface SharedFields {
  name: string | null;
  developer: string | null;
  status: Status | null;
  possession: string | null;
  towers: number | null;
  floors: number | null;
  units: number | null;
}
export interface RegisterFields extends SharedFields {
  lat: number | null;
  lon: number | null;
  price_source: string | null;
  record_url: string | null;
  read_on: string | null;
}
export interface StaffFields extends SharedFields {
  rate_per_sqft: number | null;
  floor_rise: number | null;
  floor_rise_from: number | null;
  parking: number | null;
  other_charges: number | null;
  maintenance_per_sqft: number | null;
  amenities: string[];
  description: string | null;
  website: string | null;
  tour3d: boolean;
  price_source: string | null;
  last_checked: string | null;
}

/** A project as admin sees it: merged, with each side beside it and what stops it being public. */
export interface AdminProject extends Omit<Project, "lat" | "lon"> {
  lat: number | null;
  lon: number | null;
  heldReason: string | null;
  positionChecked: boolean;
  /** Staff's switch. */
  published: boolean;
  /** Whether the public can see it now: switched on, and no reasons against. */
  isPublic: boolean;
  reasons: Reason[];
  daysUnchecked: number | null;
  register: RegisterFields | null;
  staff: StaffFields | null;
}

interface Row {
  id: number;
  slug: string;
  node: string | null;
  node_name: string | null;
  node_published: boolean | null;
  tier: Tier;
  held_reason: string | null;
  published: boolean;
  sample: boolean;
  lat: number | null;
  lon: number | null;
  position_checked: boolean;
  updated_at: Date;
  staff: StaffFields | null;
  register: RegisterFields | null;
  phases: {
    id: number;
    rera_no: string | null;
    name: string | null;
    qr_url: string | null;
    r: {
      name: string | null; promoter: string | null; qr_url: string | null; registered_on: string | null; possession: string | null;
      possession_history: Phase["possessionHistory"]; towers: number | null; floors: number | null; units: number | null;
      sold: number | null; progress_pct: number | null; read_on: string | null;
    } | null;
    mix: Phase["unitMix"];
  }[];
  configs: Config[];
  points: { date: string; rate: number }[];
  paid: Project["registeredPrices"];
  media: Media[];
}

// jsonb turns dates into YYYY-MM-DD text, which keeps time zones out of it.
const SELECT = `
  select p.*, n.name as node_name, n.published as node_published, to_jsonb(s) as staff, to_jsonb(r) as register,
    (select coalesce(jsonb_agg(jsonb_build_object(
        'id', h.id, 'rera_no', h.rera_no, 'name', h.name, 'qr_url', h.qr_url,
        'r', (select to_jsonb(hr) from phase_register hr where hr.phase_id = h.id),
        'mix', (select coalesce(jsonb_agg(jsonb_build_object('bhk', m.bhk, 'carpet', m.carpet, 'units', m.units, 'sold', m.sold) order by m.bhk, m.carpet), '[]')
                from register_configurations m where m.phase_id = h.id)
      ) order by h.sort, h.id), '[]') from phases h where h.project_id = p.id) as phases,
    (select coalesce(jsonb_agg(jsonb_build_object('bhk', c.bhk, 'carpet', c.carpet, 'price', c.price, 'rent', coalesce(c.rent, 0)) order by c.sort, c.id), '[]')
      from configurations c where c.project_id = p.id) as configs,
    (select coalesce(jsonb_agg(jsonb_build_object('date', to_char(t.on_date, 'YYYY-MM'), 'rate', t.rate) order by t.on_date), '[]')
      from price_points t where t.project_id = p.id) as points,
    (select coalesce(jsonb_agg(jsonb_build_object('quarter', g.quarter, 'rate', g.rate, 'sales', g.sales) order by g.quarter), '[]')
      from registered_prices g where g.project_id = p.id) as paid,
    (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'kind', f.kind, 'url', f.url, 'alt', f.alt, 'permission', f.permission,
        'credit', f.credit, 'source_url', f.source_url, 'withdrawn', f.withdrawn,
        'width', f.width, 'height', f.height) order by f.sort, f.id), '[]') from media f where f.project_id = p.id) as media
  from projects p
  left join nodes n on n.slug = p.node
  left join project_staff s on s.project_id = p.id
  left join project_register r on r.project_id = p.id`;

function merge(row: Row): AdminProject {
  const { staff: s, register: r } = row;
  const full = row.tier === "full";
  const phases: Phase[] = row.phases.map((h) => ({
    id: h.id,
    name: h.name ?? h.r?.name ?? null,
    reraNo: h.rera_no,
    qrUrl: h.qr_url ?? h.r?.qr_url ?? null,
    promoter: h.r?.promoter ?? null,
    registeredOn: h.r?.registered_on ?? null,
    possession: h.r?.possession ?? null,
    possessionHistory: h.r?.possession_history ?? [],
    towers: h.r?.towers ?? null,
    floors: h.r?.floors ?? null,
    units: h.r?.units ?? null,
    sold: h.r?.sold ?? null,
    progressPct: h.r?.progress_pct ?? null,
    readOn: h.r?.read_on ?? null,
    unitMix: h.mix,
  }));
  const name = s?.name ?? r?.name ?? null;
  const developer = s?.developer ?? r?.developer ?? null;
  const status = s?.status ?? r?.status ?? null;
  const lat = row.lat ?? r?.lat ?? null;
  const lon = row.lon ?? r?.lon ?? null;
  // Each tier answers for its own prices: asking ones for Full, registered ones for Register.
  const priceSource = (full ? s?.price_source : r?.price_source) ?? null;
  // Reading the register again says nothing about an asking price, so on a Full page only staff move this date.
  const lastChecked = (full ? s?.last_checked : r?.read_on) ?? null;
  const check = publishCheck({
    tier: row.tier, heldReason: row.held_reason, name, developer, status, node: row.node_published ? row.node : null, lat, lon,
    positionChecked: row.position_checked, phases, priceSource, registeredPrices: row.paid, lastChecked, sample: row.sample,
    costs: {
      floors: s?.floors ?? r?.floors ?? null, floorRise: s?.floor_rise ?? null, parking: s?.parking ?? null,
      otherCharges: s?.other_charges ?? null, maintenancePerSqft: s?.maintenance_per_sqft ?? null,
    },
    floorRiseFrom: s?.floor_rise_from ?? null, flats: row.configs,
  });
  return {
    id: row.id,
    slug: row.slug,
    name: name ?? "",
    developer: developer ?? "",
    node: row.node ?? "",
    nodeName: row.node_name ?? "",
    tier: row.tier,
    lat,
    lon,
    status: status ?? "under-construction", // never public without one
    possession: (s?.possession ?? r?.possession ?? "").slice(0, 7),
    towers: s?.towers ?? r?.towers ?? 0,
    floors: s?.floors ?? r?.floors ?? 0,
    units: s?.units ?? r?.units ?? 0,
    ratePerSqft: full ? (s?.rate_per_sqft ?? null) : null,
    configs: full ? row.configs : [],
    floorRise: s?.floor_rise ?? null,
    floorRiseFrom: s?.floor_rise_from ?? 1,
    parking: s?.parking ?? null,
    otherCharges: s?.other_charges ?? null,
    maintenancePerSqft: s?.maintenance_per_sqft ?? null,
    amenities: s?.amenities ?? [],
    description: s?.description ?? null,
    website: s?.website ?? null,
    reraNo: phases[0]?.reraNo ?? "",
    phases,
    priceHistory: full ? row.points : [],
    registeredPrices: row.paid,
    media: row.media,
    priceSource: priceSource ?? "",
    lastChecked: lastChecked ?? "",
    stale: check.stale,
    recordUrl: r?.record_url ?? null,
    sample: row.sample,
    updatedAt: row.updated_at.toISOString(),
    tour3d: full && (s?.tour3d ?? false),
    heldReason: row.held_reason,
    positionChecked: row.position_checked,
    published: row.published,
    isPublic: row.published && check.reasons.length === 0,
    reasons: check.reasons,
    daysUnchecked: check.daysUnchecked,
    register: r,
    staff: s,
  };
}

/** Only what the public may see. Pictures that may not be shown stay out. */
function toPublic(a: AdminProject): Project {
  const { heldReason, positionChecked, published, isPublic, reasons, daysUnchecked, register, staff, ...p } = a;
  void [heldReason, positionChecked, published, isPublic, reasons, daysUnchecked, register, staff];
  return { ...p, lat: p.lat!, lon: p.lon!, media: p.media.filter(mayShow) };
}

/**
 * An embedded database (local work, tests, a demo with no server) gets the real stations, schools and hospitals by
 * itself, and the invented projects when it has none. With DATABASE_URL set this never happens: there they are the
 * commands `npm run db:reference`, which every deploy runs, and `npm run db:sample`.
 *
 * A production server loads the invented projects only with ALLOW_SAMPLE=1. A build without DATABASE_URL still does,
 * in memory: it answers no visitor, and the server that would serve its pages refuses to start without a database.
 */
let filling: Promise<void> | undefined;
function fillEmbedded(): Promise<void> {
  if (process.env.DATABASE_URL) return Promise.resolve();
  // Two first requests at once must not both fill it.
  return (filling ??= fillIfEmpty().finally(() => { filling = undefined; }));
}
async function fillIfEmpty() {
  const [{ places: hasPlaces, projects: hasProjects }] = await q<{ places: boolean; projects: boolean }>(
    "select exists (select 1 from places) as places, exists (select 1 from projects) as projects");
  if (!hasPlaces) {
    const [{ loadPlaces }, places] = await Promise.all([import("../scripts/load-reference-data.mjs"), import("@/data/places.json")]);
    await tx((t) => loadPlaces(t, places.default));
  }
  if (hasProjects || !mayLoadSample()) return;
  const [{ loadSample }, projects, connectivity, trend] = await Promise.all([
    import("../scripts/load-sample-data.mjs"),
    import("@/data/projects.json"),
    import("@/data/connectivity.json"),
    import("@/data/locality-trend.json"),
  ]);
  await tx((t) => loadSample(t, { projects: projects.default, connectivity: connectivity.default, trend: trend.default }));
}

export interface Drive { to: string; name: string; km: number; min: number; via: string }

interface Snapshot {
  projects: Project[];
  bySlug: Map<string, Project>;
  cards: Card[];
  names: Map<string, string>;
  aliases: Map<string, string>;
  places: Place[];
  links: Map<number, { roads: Record<string, number>; drives: Drive[] }>;
  rates: Map<string, { label: string; points: { year: number; rate: number }[] }>;
}

async function load(): Promise<Snapshot> {
  await fillEmbedded();
  const [rows, names, aliases, places, links, rates] = await Promise.all([
    q<Row>(`${SELECT} where p.published and p.tier <> 'held' order by p.id`),
    q<{ slug: string; name: string | null }>(
      `select p.slug, coalesce(s.name, r.name) as name from projects p
       left join project_staff s on s.project_id = p.id left join project_register r on r.project_id = p.id`,
    ),
    q<{ old: string; slug: string }>("select a.slug as old, p.slug from slug_aliases a join projects p on p.id = a.project_id"),
    q<Place>("select name, kind, lat, lon, mode, line from places order by id"),
    q<{ project_id: number; roads: Record<string, number>; drives: Drive[] }>("select project_id, roads, drives from project_connectivity"),
    q<{ node: string; year: number; rate: number; source: string }>("select node, year, rate, source from node_rates order by node, year"),
  ]);
  const projects = rows.map(merge).filter((p) => p.isPublic).map(toPublic);
  const nameOf = new Map(names.map((n) => [n.slug, n.name ?? n.slug]));
  for (const a of aliases) if (!nameOf.has(a.old)) nameOf.set(a.old, nameOf.get(a.slug)!);
  const trends: Snapshot["rates"] = new Map();
  for (const r of rates) {
    const t = trends.get(r.node) ?? { label: r.source, points: [] };
    t.points.push({ year: r.year, rate: r.rate });
    trends.set(r.node, t);
  }
  return {
    projects,
    bySlug: new Map(projects.map((p) => [p.slug, p])),
    cards: projects.map((p) => card(p, places)),
    names: nameOf,
    aliases: new Map(aliases.map((a) => [a.old, a.slug])),
    places,
    links: new Map(links.map((l) => [l.project_id, l])),
    rates: trends,
  };
}

const snapshot = () => cached("catalogue", load);

/** Call after any write to the catalogue made inside the site. Every cached page is rebuilt on its next visit. */
export function invalidateCatalogue(): void {
  clearCached();
  try {
    revalidatePath("/", "layout");
  } catch {
    // Not inside a Next request (a script or a job). Pages pick the change up within a minute instead.
  }
}

// Public reads.

export async function allProjects(): Promise<Project[]> {
  return (await snapshot()).projects;
}

export async function getProject(slug: string): Promise<Project | undefined> {
  return (await snapshot()).bySlug.get(slug);
}

/** The current address of a public project that used to live at `slug`. Answer the old one with a permanent redirect. */
export async function movedTo(slug: string): Promise<string | undefined> {
  const s = await snapshot();
  const now = s.aliases.get(slug);
  return now && s.bySlug.has(now) ? now : undefined;
}

/** A project's name by its present or an old slug, whether or not it is public, for staff screens. */
export async function projectName(slug: string | null | undefined): Promise<string | null> {
  return slug ? ((await snapshot()).names.get(slug) ?? null) : null;
}

export async function allCards(): Promise<Card[]> {
  return (await snapshot()).cards;
}

export async function toCard(p: Project): Promise<Card> {
  return card(p, (await snapshot()).places);
}

export async function allPlaces(): Promise<Place[]> {
  return (await snapshot()).places;
}

export async function nearby(p: { lat: number; lon: number }) {
  const { places } = await snapshot();
  return {
    stations: nearest(places, p, "station", 3),
    schools: nearest(places, p, "school", 3),
    schoolsWithin2km: places.filter((x) => x.kind === "school" && km(p, x) <= 2).length,
    hospitals: nearest(places, p, "hospital", 3),
    colleges: nearest(places, p, "college", 2),
    malls: nearest(places, p, "mall", 2),
    airportKm: km(p, LANDMARKS.airport),
    setuKm: km(p, LANDMARKS.setu),
  };
}

/** The locality rate by year. `points` is empty for a node with none on file. */
export async function localityTrend(node: string): Promise<{ label: string; points: { year: number; rate: number }[] }> {
  return (await snapshot()).rates.get(node) ?? { label: "", points: [] };
}

/** Road distances and drive times, where they have been worked out for this project. */
export async function roadLinks(projectId: number) {
  return (await snapshot()).links.get(projectId);
}

// Staff reads and the change log.

export const ADMIN_SORTS = ["name", "area", "tier", "status", "checked"] as const;
export type AdminSort = (typeof ADMIN_SORTS)[number];

export interface AdminFilter {
  tier?: Tier;
  /** An area's slug, or "none" for projects in no area. */
  node?: string;
  /** Part of the name, developer, slug or MahaRERA number. */
  search?: string;
  status?: Status;
  /** Part of the developer's name, or of a registered promoter's. */
  developer?: string;
  pictures?: boolean;
  slugs?: string[];
  // Worked out by lib/publish.ts, not stored.
  state?: "yes" | "no" | "ready" | "blocked";
  reason?: ReasonCode;
  stale?: boolean;
  /** Without one, in the order they were added. */
  sort?: AdminSort;
  desc?: boolean;
  limit?: number;
  offset?: number;
}

/** One project as the public sees it at this point of a transaction, or null when they do not. For telling whether a save shows. */
export async function publicProject(run: Query, id: number): Promise<Project | null> {
  const [row] = await run<Row>(`${SELECT} where p.id = $1 and p.published and p.tier <> 'held'`, [id]);
  const p = row && merge(row);
  return p?.isPublic ? toPublic(p) : null;
}

const ADMIN_WHERE = `
  ($1::text is null or p.tier = $1)
  and ($2::text is null or case when $2 = 'none' then p.node is null else p.node = $2 end)
  and ($3::text is null or strpos(lower(concat_ws(' ', p.slug, s.name, r.name, s.developer, r.developer)), lower($3)) > 0
       or exists (select 1 from phases h where h.project_id = p.id and strpos(lower(h.rera_no), lower($3)) > 0))
  and ($4::text is null or coalesce(s.status, r.status) = $4)
  and ($5::text is null or strpos(lower(concat_ws(' ', s.developer, r.developer)), lower($5)) > 0
       or exists (select 1 from phases h join phase_register f on f.phase_id = h.id where h.project_id = p.id and strpos(lower(f.promoter), lower($5)) > 0))
  and ($6::boolean is null or exists (select 1 from media f where f.project_id = p.id) = $6)
  and ($7::text[] is null or p.slug = any($7))`;
const adminParams = (f: AdminFilter) => [
  f.tier ?? null, f.node || null, f.search?.trim() || null, f.status ?? null, f.developer?.trim() || null, f.pictures ?? null, f.slugs ?? null,
];
const ORDER: Record<AdminSort, string> = {
  name: "lower(coalesce(s.name, r.name, p.slug))",
  area: "n.name",
  tier: "array_position(array['full', 'register', 'held'], p.tier::text)",
  status: "array_position(array['new-launch', 'under-construction', 'ready'], coalesce(s.status, r.status)::text)",
  checked: "case when p.tier = 'full' then s.last_checked else r.read_on end",
};

/** Whether a project passes the filters that are worked out, not stored. */
function passes(p: AdminProject, f: AdminFilter): boolean {
  const blocked = p.reasons.length > 0;
  if (f.state === "yes" && !p.isPublic) return false;
  if (f.state === "no" && p.isPublic) return false;
  if (f.state === "ready" && (blocked || p.published)) return false;
  if (f.state === "blocked" && !blocked) return false;
  if (f.reason && !p.reasons.some((r) => r.code === f.reason)) return false;
  return f.stale === undefined || p.stale === f.stale;
}
const workedOut = (f: AdminFilter) => Boolean(f.state || f.reason || f.stale !== undefined);

/** Every project, held and hidden ones included, with the reasons each is not public. Never cached. */
export async function adminProjects(f: AdminFilter = {}): Promise<AdminProject[]> {
  await fillEmbedded();
  const all = workedOut(f);
  const order = f.sort ? `${ORDER[f.sort]} ${f.desc ? "desc" : "asc"} nulls last, p.id` : "p.id";
  const from = f.offset ?? 0;
  const rows = await q<Row>(`${SELECT} where ${ADMIN_WHERE} order by ${order} limit $8 offset $9`, [
    ...adminParams(f), all ? null : (f.limit ?? null), all ? 0 : from,
  ]);
  const list = rows.map(merge);
  return all ? list.filter((p) => passes(p, f)).slice(from, f.limit === undefined ? undefined : from + f.limit) : list;
}

/** One page of a staff list, and how many there are in all. A page past the end is answered with the last one. */
export async function adminProjectsPage(f: AdminFilter, page: number, size: number): Promise<{ rows: AdminProject[]; total: number; page: number }> {
  if (workedOut(f)) {
    const all = await adminProjects(f);
    const at = clampPage(page, size, all.length);
    return { rows: all.slice((at - 1) * size, at * size), total: all.length, page: at };
  }
  await fillEmbedded();
  const [{ n: total }] = await q<{ n: number }>(
    `select count(*)::int as n from projects p left join project_staff s on s.project_id = p.id
     left join project_register r on r.project_id = p.id where ${ADMIN_WHERE}`, adminParams(f));
  const at = clampPage(page, size, total);
  return { rows: await adminProjects({ ...f, limit: size, offset: (at - 1) * size }), total, page: at };
}

/** Developers and registered promoters, for the suggestions in the filter. */
export async function developerNames(): Promise<string[]> {
  const rows = await q<{ name: string }>(
    `select name from (select developer as name from project_staff union select developer from project_register union select promoter from phase_register) d
     where name <> '' order by lower(name) limit 1000`);
  return rows.map((r) => r.name);
}

export async function adminProject(slug: string): Promise<AdminProject | undefined> {
  await fillEmbedded();
  const [row] = await q<Row>(`${SELECT} where p.slug = $1`, [slug]);
  return row && merge(row);
}

export interface Change {
  field: string; // as named in Project
  old: string | number | null;
  new: string | number | null;
}

/**
 * Records what changed. Pass the `q` of the transaction that makes the change, so both are kept or neither is.
 * `source` is "import" or "staff:<email>". Entries whose value did not move are dropped.
 */
export async function logChanges(run: Query, projectId: number, source: string, changes: Change[]): Promise<void> {
  const text = (v: Change["old"]) => (v === null ? null : String(v));
  for (const c of changes) {
    if (text(c.old) === text(c.new)) continue;
    await run("insert into catalogue_changes (project_id, field, old, new, source) values ($1, $2, $3, $4, $5)", [
      projectId, c.field, text(c.old), text(c.new), source,
    ]);
  }
}

function nearest(places: Place[], p: { lat: number; lon: number }, kind: Place["kind"], count: number): NearPlace[] {
  // Stations on lines without suburban trains are left out: nobody commutes from them.
  return places.filter((x) => x.kind === kind && x.line !== "other")
    .map((x) => ({ ...x, km: km(p, x) }))
    .sort((a, b) => a.km - b.km)
    .slice(0, count);
}

function card(p: Project, places: Place[]): Card {
  const st = nearest(places, p, "station", 1)[0];
  const prices = p.configs.map((c) => c.price);
  const mix = p.configs.length ? p.configs : p.phases.flatMap((h) => h.unitMix);
  return {
    slug: p.slug,
    name: p.name,
    developer: p.developer,
    ...(!p.developer && { promoter: listNames(promotersOf(p.phases)) || null }),
    node: p.node,
    nodeName: p.nodeName,
    tier: p.tier,
    lat: p.lat,
    lon: p.lon,
    status: p.status,
    possession: p.possession,
    towers: p.towers,
    floors: p.floors,
    bhks: [...new Set(mix.map((c) => c.bhk))].sort((a, b) => a - b),
    priceMin: prices.length ? Math.min(...prices) : null,
    priceMax: prices.length ? Math.max(...prices) : null,
    ratePerSqft: p.ratePerSqft,
    station: st ? { name: st.name, km: st.km, mode: st.mode } : null,
    lastChecked: p.lastChecked,
    tour3d: p.tour3d,
  };
}
