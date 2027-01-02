import { AsyncLocalStorage } from "node:async_hooks";
import { audit } from "@/lib/audit";
import { allCards, invalidateCatalogue, logChanges, publicProject, type Change, type RegisterFields, type StaffFields } from "@/lib/catalog";
import { tx, type Query } from "@/lib/db";
import { MIN_PROJECTS, PAGE_FILTERS, PAGE_SIZE, pageHref } from "@/lib/filters";
import { assess, lockCatalogue } from "@/lib/import/assess";
import { indexNow } from "@/lib/indexnow";
import { pageIndex } from "@/lib/page-index";
import { purgeEverything, purgePaths, purgeReady } from "@/lib/purge";
import type { Staff } from "@/lib/staff";
import type { Tier } from "@/lib/types";
import { Refusal } from "./http";

/**
 * Every admin change to a project goes through `changeWithin`: the write, the change log that buyer alerts read and
 * the audit entry are one transaction, and only then are the public pages refreshed.
 *
 * Admin code writes only the staff side of the catalogue. See the header of db/migrations/0010_catalogue.sql.
 */

export interface StoredConfig { id: number; bhk: number; carpet: number; price: number; rent: number | null }
export interface StoredPhase { id: number; rera_no: string | null; name: string | null; qr_url: string | null; filed: boolean }

/** A project as stored, both sides, read inside the transaction with its row locked. */
export interface Stored {
  id: number;
  slug: string;
  node: string | null;
  tier: Tier;
  held_reason: string | null;
  published: boolean;
  lat: number | null;
  lon: number | null;
  position_checked: boolean;
  staff: StaffFields | null;
  register: RegisterFields | null;
  configs: StoredConfig[];
  phases: StoredPhase[];
}

async function read(run: Query, where: "slug" | "id", value: string | number): Promise<Stored | undefined> {
  // The lock comes first, in its own statement, so what is read next is what the previous save left.
  const [row] = await run<{ id: number }>(`select id from projects where ${where} = $1 for update`, [value]);
  if (!row) return undefined;
  const [p] = await run<Stored>(
    `select p.id, p.slug, p.node, p.tier, p.held_reason, p.published, p.lat, p.lon, p.position_checked,
       (select to_jsonb(s) - 'project_id' from project_staff s where s.project_id = p.id) as staff,
       (select to_jsonb(r) - 'project_id' from project_register r where r.project_id = p.id) as register,
       (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'bhk', c.bhk, 'carpet', c.carpet, 'price', c.price, 'rent', c.rent) order by c.sort, c.id), '[]')
        from configurations c where c.project_id = p.id) as configs,
       (select coalesce(jsonb_agg(jsonb_build_object('id', h.id, 'rera_no', h.rera_no, 'name', h.name, 'qr_url', h.qr_url,
          'filed', exists (select 1 from phase_register f where f.phase_id = h.id)) order by h.sort, h.id), '[]')
        from phases h where h.project_id = p.id) as phases
     from projects p where p.id = $1`,
    [row.id],
  );
  return p;
}

const configsText = (list: StoredConfig[]) =>
  list.map((c) => `${c.bhk} BHK ${c.carpet} sq ft at ${c.price}${c.rent ? `, rent ${c.rent}` : ""}`).join("; ") || null;
const phasesText = (list: StoredPhase[]) =>
  list.map((h) => [h.rera_no ?? "no number", h.name, h.qr_url].filter(Boolean).join(" ")).join("; ") || null;

/** The staff side, flat, as the audit list and the spreadsheet preview show it. */
function entered(p: Stored): Record<string, unknown> {
  return {
    slug: p.slug, node: p.node, tier: p.tier, held_reason: p.held_reason, published: p.published, lat: p.lat, lon: p.lon,
    position_checked: p.position_checked, ...p.staff, amenities: p.staff?.amenities.join(", ") || null,
    tour3d: p.staff?.tour3d ?? false, configs: configsText(p.configs), phases: phasesText(p.phases),
  };
}

/**
 * What a reader of the site would see, by the names of the read model. Dates of checks are left out: they are not news.
 * Buyer alerts fire on `ratePerSqft`, `priceMin` and `priceMax` in rupees and `possession` as YYYY-MM. Keep those four as they are.
 * An asking price is public only on a Full project. On any other it is staff's note, so here it is null.
 */
function shown(p: Stored): Record<string, Change["old"]> {
  const s = p.staff, r = p.register;
  const full = p.tier === "full";
  const prices = full ? p.configs.map((c) => c.price) : [];
  return {
    slug: p.slug, node: p.node, tier: p.tier, published: String(p.published),
    name: s?.name ?? r?.name ?? null,
    developer: s?.developer ?? r?.developer ?? null,
    status: s?.status ?? r?.status ?? null,
    possession: (s?.possession ?? r?.possession)?.slice(0, 7) ?? null,
    towers: s?.towers ?? r?.towers ?? null,
    floors: s?.floors ?? r?.floors ?? null,
    units: s?.units ?? r?.units ?? null,
    ratePerSqft: (full ? s?.rate_per_sqft : null) ?? null,
    priceMin: prices.length ? Math.min(...prices) : null,
    priceMax: prices.length ? Math.max(...prices) : null,
    floorRise: s?.floor_rise ?? null,
    floorRiseFrom: s?.floor_rise_from ?? null,
    parking: s?.parking ?? null,
    otherCharges: s?.other_charges ?? null,
    maintenancePerSqft: s?.maintenance_per_sqft ?? null,
    amenities: s?.amenities.join(", ") || null,
    description: s?.description ?? null,
    configs: full ? configsText(p.configs) : null,
  };
}

export interface FieldChange { field: string; from: unknown; to: unknown }

function difference(before: Record<string, unknown>, after: Record<string, unknown>): FieldChange[] {
  return Object.keys({ ...before, ...after })
    .map((field) => ({ field, from: before[field] ?? null, to: after[field] ?? null }))
    .filter((c) => c.from !== c.to);
}

/**
 * What a finished save touched, for refreshing the pages that show it. `open`: switched on, before or after.
 * `visible`: something a visitor sees is different, so copies of the pages are out of date.
 */
export interface Touched { slugs: string[]; nodes: string[]; open: boolean; visible: boolean }

/** One project's public side as text, without when it was last written, which every save moves. */
async function publicText(run: Query, id: number): Promise<string> {
  const p = await publicProject(run, id);
  return JSON.stringify(p && { ...p, updatedAt: null });
}

type Work<T> = (run: Query, p: Stored) => Promise<T>;
interface Outcome<T> { value: T; slug: string; changes: FieldChange[]; touched: Touched }

/** The part inside a transaction, so that a spreadsheet can make many changes in one. */
export async function changeWithin<T>(
  run: Query, staff: Pick<Staff, "email">, by: { slug: string } | { id: number }, action: string, work: Work<T>, detail: Record<string, unknown> = {},
): Promise<Outcome<T>> {
  const before = "slug" in by ? await read(run, "slug", by.slug) : await read(run, "id", by.id);
  if (!before) throw new Refusal("That project is not in the catalogue.", 404);
  const seen = await publicText(run, before.id);
  const value = await work(run, before);
  const after = (await read(run, "id", before.id))!;
  const [was, is] = [shown(before), shown(after)];
  await logChanges(run, before.id, `staff:${staff.email}`, Object.keys(is).map((field) => ({ field, old: was[field], new: is[field] })));
  const changes = difference(entered(before), entered(after));
  await audit(staff, action, `project:${after.slug}`, { ...detail, ...(changes.length && { changes }) }, run);
  const open = (p: Stored) => p.published && p.tier !== "held";
  return {
    value, slug: after.slug, changes,
    touched: {
      slugs: [...new Set([before.slug, after.slug])],
      nodes: [...new Set([before.node, after.node])].filter((n) => n !== null),
      open: open(before) || open(after),
      visible: seen !== (await publicText(run, before.id)),
    },
  };
}

export async function changeProject<T>(
  staff: Pick<Staff, "email">, slug: string, action: string, work: Work<T>, detail?: Record<string, unknown>,
): Promise<Omit<Outcome<T>, "touched">> {
  const { touched, ...out } = await tx((run) => changeWithin(run, staff, { slug }, action, work, detail));
  await refresh([touched]);
  return out;
}

/** Works positions, areas and tiers out again (see assess), and says which switched-on projects that moved. */
export async function reassess(run: Query, staff: Pick<Staff, "email">): Promise<{ ids: number[]; touched: Touched[] }> {
  await lockCatalogue(run);
  const published = () => run<{ id: number; slug: string; node: string | null; open: boolean }>("select id, slug, node, tier <> 'held' as open from projects where published");
  const before = new Map((await published()).map((p) => [p.id, p]));
  const ids = await assess(run, `staff:${staff.email}`);
  const changed = new Set(ids);
  const after = before.size && ids.length ? (await published()).filter((p) => changed.has(p.id)) : [];
  const touched = after.map((p) => {
    const was = before.get(p.id);
    const open = p.open || Boolean(was?.open);
    return { slugs: [p.slug], nodes: [...new Set([was?.node, p.node])].filter((n) => typeof n === "string"), open, visible: open };
  });
  return { ids, touched };
}

/**
 * The pages that list projects: every page of the home list and of these areas' lists and filters, and all that
 * lib/page-index.ts knows (rates, stations, developers, comparisons). Null when it cannot be worked out.
 */
async function listed(nodes: string[]): Promise<string[] | null> {
  try {
    const [index, cards] = await Promise.all([pageIndex(), allCards()]);
    const pages = (path: string, count: number) => Array.from({ length: Math.max(1, Math.ceil(count / PAGE_SIZE)) }, (_, i) => pageHref(path, i + 1));
    const lists = nodes.flatMap((n) => {
      const own = cards.filter((c) => c.node === n);
      const filters = Object.entries(PAGE_FILTERS).map(([key, f]) => ({ key, count: own.filter(f.test).length })).filter((f) => f.count >= MIN_PROJECTS);
      return [...pages(`/navi-mumbai/${n}`, own.length), ...filters.flatMap((f) => pages(`/navi-mumbai/${n}/${f.key}`, f.count))];
    });
    return [...pages("/", cards.length), "/navi-mumbai", ...lists, ...Object.values(index).flat().map((e) => e.path)];
  } catch (e) {
    console.error("The pages to clear could not be listed:", e instanceof Error ? e.message : e);
    return null;
  }
}

/** Saves waiting for one refresh at the end, while `together` runs. */
const waiting = new AsyncLocalStorage<Touched[]>();

/** Runs many saves with one refresh of the public pages after the last, not one after each. Those that were kept are refreshed even if `work` throws. */
export async function together<T>(work: () => Promise<T>): Promise<T> {
  const list: Touched[] = [];
  try {
    return await waiting.run(list, work);
  } finally {
    if (list.length) await refresh(list);
  }
}

/** After a save commits: clears our own copy, then Cloudflare's if a visitor would see a difference, then tells search engines about pages that are public. */
export async function refresh(touched: Touched[]): Promise<void> {
  const later = waiting.getStore();
  if (later) return void later.push(...touched);
  const visible = touched.filter((t) => t.visible);
  const purging = purgeReady() && visible.length > 0;
  const nodes = [...new Set(visible.flatMap((t) => t.nodes))];
  // Our copy still holds the pages as they were, some of which the save may have ended. Cloudflare can hold those too.
  const before = purging ? await listed(nodes) : [];
  invalidateCatalogue();
  const project = (t: Touched) => t.slugs.map((s) => `/projects/${s}`);
  const area = (t: Touched) => t.nodes.map((n) => `/navi-mumbai/${n}`);
  if (purging) {
    const after = await listed(nodes);
    if (before && after) await purgePaths(["/api/pins", "/sitemap.xml", "/sitemap-index.xml", ...visible.flatMap(project), ...before, ...after]);
    else await purgeEverything();
  }
  // A project that is not switched on is not announced: its address would give it away.
  const open = touched.filter((t) => t.open);
  if (open.length) await indexNow([...new Set(open.flatMap((t) => [...project(t), ...area(t)]))]);
}
