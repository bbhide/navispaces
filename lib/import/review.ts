import { createHash } from "node:crypto";
import { z } from "zod";
import { Refusal } from "@/lib/admin/http";
import { changeWithin, reassess, refresh, type Touched } from "@/lib/admin/save";
import { audit } from "@/lib/audit";
import { q, tx, type Query } from "@/lib/db";
import { inBoundary } from "@/lib/geo";
import type { Staff } from "@/lib/staff";
import type { Boundary } from "@/lib/types";
import { lockCatalogue } from "./assess";
import { filedNode, REASON, type TrustCode } from "./rules";

/** Staff's side of positions. Accepting a position is the only thing here that writes to projects. */

type Who = Pick<Staff, "email">;
export const PER_PAGE = 50;
export const STATES = ["waiting", "trusted", "accepted", "rejected"] as const;
export type ReviewState = (typeof STATES)[number];

/**
 * The project's own page can check a position, or take the check back, without coming through here. The project has
 * the last word, so the queue closes or opens with it at once.
 */
const STATE = "case when p.position_checked then 'accepted' when v.state = 'accepted' then 'waiting' else v.state end";

export interface ReviewItem {
  id: number;
  slug: string;
  name: string;
  promoter: string | null;
  reraNo: string | null;
  recordUrl: string | null;
  /** The place names in the filing. */
  filed: string;
  /** The node those names spell, if any. A hint, not a finding. */
  filedNode: string | null;
  lat: number | null;
  lon: number | null;
  node: string | null;
  code: TrustCode | null;
  reason: string | null;
  heldReason: string | null;
}

export interface ReviewPage { items: ReviewItem[]; total: number; counts: { state: ReviewState; code: TrustCode | null; n: number }[] }

export async function reviewPage(f: { state: ReviewState; code?: string; page: number }): Promise<ReviewPage> {
  const [counts, slugs, rows] = await Promise.all([
    q<ReviewPage["counts"][number]>(`select ${STATE} as state, v.code, count(*)::int as n from position_reviews v join projects p on p.id = v.project_id group by 1, 2 order by n desc`),
    q<{ slug: string }>("select slug from nodes"),
    q<Omit<ReviewItem, "filed" | "filedNode"> & { locality: string | null; taluka: string | null; pincode: string | null }>(
      `select p.id, p.slug, coalesce(s.name, r.name, p.slug) as name, f.facts ->> 'promoter_name' as promoter, h.rera_no as "reraNo",
         f.facts ->> 'maharera_url' as "recordUrl", f.facts ->> 'locality' as locality, f.facts ->> 'taluka' as taluka, f.facts ->> 'pincode' as pincode,
         coalesce(case when p.position_checked then p.lat end, v.lat) as lat, coalesce(case when p.position_checked then p.lon end, v.lon) as lon,
         case when p.position_checked then p.node else v.node end as node, v.code, v.reason, p.held_reason as "heldReason"
       from position_reviews v join projects p on p.id = v.project_id
       left join project_register r on r.project_id = p.id left join project_staff s on s.project_id = p.id
       left join lateral (select id, rera_no from phases where project_id = p.id order by sort, id limit 1) h on true
       left join register_filings f on f.phase_id = h.id
       where ${STATE} = $1 and ($2::text is null or v.code = $2)
       -- First the projects that only their position is holding back.
       order by p.held_reason is not distinct from $3 desc, v.lat is null, p.id limit $4 offset $5`,
      [f.state, f.code ?? null, REASON.position, PER_PAGE, (f.page - 1) * PER_PAGE],
    ),
  ]);
  const known = new Set(slugs.map((s) => s.slug));
  return {
    counts,
    total: counts.filter((c) => c.state === f.state && (!f.code || c.code === f.code)).reduce((n, c) => n + c.n, 0),
    items: rows.map(({ locality, taluka, pincode, ...r }) => ({
      ...r, filed: [locality, taluka, pincode].filter(Boolean).join(", "), filedNode: filedNode(locality, known),
    })),
  };
}

export const decisionBody = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("accept"),
    lat: z.number({ error: "Put the pin on the map first." }).min(18, "That pin is not near Navi Mumbai.").max(20, "That pin is not near Navi Mumbai."),
    lon: z.number({ error: "Put the pin on the map first." }).min(72, "That pin is not near Navi Mumbai.").max(74, "That pin is not near Navi Mumbai."),
    /** Null: it is in none of our areas. */
    node: z.string().nullable(),
  }),
  z.object({ action: z.literal("reject") }),
]);

interface Pin { lat: number; lon: number; node: string | null }

async function accept(run: Query, staff: Who, id: number, pin: Pin): Promise<Touched> {
  if (pin.node) {
    const [area] = await run<{ name: string; boundary: Boundary | null; status: string }>("select name, boundary, boundary_status as status from nodes where slug = $1", [pin.node]);
    if (!area) throw new Refusal("There is no such area.");
    if (area.boundary && area.status === "confirmed" && !inBoundary(pin, area.boundary)) throw new Refusal(`This pin is outside the outline of ${area.name}. Move the pin, or change the area first.`);
  }
  const { touched } = await changeWithin(run, staff, { id }, "position_accept", (t) =>
    t(
      `update projects set lat = $2, lon = $3, position_checked = true, position_checked_by = $4, position_checked_at = now(), node = $5 where id = $1`,
      [id, pin.lat, pin.lon, staff.email, pin.node],
    ));
  await decided(run, staff, id, "accepted");
  return touched;
}

const decided = (run: Query, staff: Who, id: number, state: ReviewState) =>
  run("update position_reviews set state = $2, decided_by = $3, decided_at = now() where project_id = $1", [id, state, staff.email]);

export async function decide(staff: Who, id: number, d: z.output<typeof decisionBody>): Promise<void> {
  const touched = await tx(async (run) => {
    await lockCatalogue(run);
    const [item] = await run<{ state: ReviewState; lat: number | null }>(
      `select ${STATE} as state, v.lat from position_reviews v join projects p on p.id = v.project_id where v.project_id = $1 for update of p, v`, [id]);
    if (!item) throw new Refusal("That project is not in the queue.", 404);
    if (item.state === "accepted") throw new Refusal("This position has already been checked. Change it on the project's own page.", 409);
    let out: Touched[] = [];
    if (d.action === "accept") out = [await accept(run, staff, id, d)];
    else {
      if (item.lat === null) throw new Refusal("There is no pin to reject.");
      await decided(run, staff, id, "rejected");
      await audit(staff, "position_reject", `project:${id}`, null, run);
    }
    return [...out, ...(await reassess(run, staff)).touched];
  });
  await refresh(touched);
}

// Accepting an area's trusted positions together.

/**
 * What a batch may hold: trusted by every rule, inside the confirmed outline of the area it goes to, and with nothing
 * of staff's in its way. A pin staff moved, or an area they chose, stays in the queue to be looked at singly.
 */
const BATCH = `from position_reviews v join projects p on p.id = v.project_id join nodes n on n.slug = v.node
  where v.state = 'trusted' and v.code is null and v.lat is not null and n.boundary_status = 'confirmed' and n.boundary is not null
    and not p.position_checked and p.lat is null and (p.node_set_by is null or p.node = v.node)`;
const SAMPLE = 20;

interface BatchRow { id: number; slug: string; lat: number; lon: number; published: boolean }
const batchRows = (run: Query, node: string, lock = "") =>
  run<BatchRow>(`select p.id, p.slug, v.lat, v.lon, p.published ${BATCH} and v.node = $1 order by p.id ${lock}`, [node]);
/** Stands for exactly these projects at exactly these pins, so what is accepted is what was on the screen. */
const keyOf = (rows: BatchRow[]) => createHash("sha256").update(rows.map((r) => `${r.id} ${r.lat} ${r.lon}`).join("\n")).digest("hex").slice(0, 32);

export const trustedBatches = () =>
  q<{ slug: string; name: string; n: number }>(`select n.slug, n.name, count(*)::int as n ${BATCH} group by n.slug, n.name, n.sort order by n.sort, n.name`);

export interface Batch {
  slug: string;
  name: string;
  boundary: Boundary;
  total: number;
  key: string;
  /** Up to 20 of them, picked without a pattern but the same ones each time. */
  sample: { id: number; slug: string; name: string; filed: string; lat: number; lon: number }[];
}

export async function trustedBatch(slug: string): Promise<Batch | null> {
  const [[area], rows] = await Promise.all([
    q<{ name: string; boundary: Boundary }>("select name, boundary from nodes where slug = $1 and boundary is not null and boundary_status = 'confirmed'", [slug]),
    batchRows(q, slug),
  ]);
  if (!area || !rows.length) return null;
  const sample = await q<Batch["sample"][number]>(
    `select p.id, p.slug, coalesce(s.name, r.name, p.slug) as name, v.lat, v.lon,
       concat_ws(', ', f.facts ->> 'locality', f.facts ->> 'taluka', f.facts ->> 'pincode') as filed
     from position_reviews v join projects p on p.id = v.project_id
     left join project_register r on r.project_id = p.id left join project_staff s on s.project_id = p.id
     left join lateral (select id from phases where project_id = p.id order by sort, id limit 1) h on true
     left join register_filings f on f.phase_id = h.id
     where p.id = any($1::int[]) order by md5(p.id::text), p.id limit ${SAMPLE}`,
    [rows.map((r) => r.id)],
  );
  return { slug, ...area, total: rows.length, key: keyOf(rows), sample };
}

export const trustedBody = z.object({
  area: z.string({ error: "Choose an area." }).min(1).max(100),
  key: z.string({ error: "Look at the sample first." }).min(1).max(64),
});

/** Accepts one area's trusted positions as they stand, as one action. If any has changed since `key` was made, none is. */
export async function acceptTrusted(staff: Who, { area, key }: z.output<typeof trustedBody>): Promise<{ accepted: number }> {
  const { rows, touched } = await tx(async (run) => {
    // Worked out again first, so that nothing rests on an answer from before some other change.
    const { touched } = await reassess(run, staff);
    await run("select set_config('navispaces.writer', '', true)"); // what follows is staff's doing, not the import's
    const found = await batchRows(run, area, "for update of p, v");
    if (!found.length || keyOf(found) !== key) throw new Refusal("These positions have changed. Reload the page and look again.", 409);
    const ids = found.map((r) => r.id);
    await run(
      `update projects p set lat = v.lat, lon = v.lon, node = v.node, position_checked = true, position_checked_by = $2, position_checked_at = now()
       from position_reviews v where v.project_id = p.id and p.id = any($1::int[])`, [ids, staff.email]);
    await run("update position_reviews set state = 'accepted', decided_by = $2, decided_at = now() where project_id = any($1::int[])", [ids, staff.email]);
    await audit(staff, "positions_accept", `area:${area}`, { count: ids.length, ids }, run);
    return { rows: found, touched };
  });
  const open = rows.filter((r) => r.published);
  await refresh([...touched, ...(open.length ? [{ slugs: open.map((r) => r.slug), nodes: [area], open: true, visible: true }] : [])]);
  return { accepted: rows.length };
}

/** Works positions, areas and tiers out again. Saving an outline does this by itself; this is for any other doubt. */
export async function recheck(staff: Who): Promise<{ changed: number }> {
  const { changed, touched } = await tx(async (run) => {
    const { ids, touched } = await reassess(run, staff);
    await audit(staff, "position_recheck", null, { changed: ids.length }, run);
    return { changed: ids.length, touched };
  });
  await refresh(touched);
  return { changed };
}

/** Projects by area and tier. `placed` false: not placed yet, so grouped by the place name in the filing. */
export async function tierCounts(): Promise<{ area: string; placed: boolean; full: number; register: number; held: number }[]> {
  const [nodes, rows] = await Promise.all([
    q<{ slug: string; name: string }>("select slug, name from nodes order by sort, name"),
    q<{ node: string | null; tier: "full" | "register" | "held"; locality: string | null; n: number }>(
      `select p.node, p.tier, f.facts ->> 'locality' as locality, count(*)::int as n from projects p
       left join lateral (select id from phases where project_id = p.id order by sort, id limit 1) h on true
       left join register_filings f on f.phase_id = h.id
       where not p.sample group by 1, 2, 3`,
    ),
  ]);
  const known = new Set(nodes.map((n) => n.slug));
  const names = new Map(nodes.map((n) => [n.slug, n.name]));
  const out = new Map<string, { area: string; placed: boolean; full: number; register: number; held: number }>();
  for (const r of rows) {
    const slug = r.node ?? filedNode(r.locality, known);
    const key = `${slug} ${r.node !== null}`;
    const row = out.get(key) ?? { area: slug ? names.get(slug)! : "Other places", placed: r.node !== null, full: 0, register: 0, held: 0 };
    row[r.tier] += r.n;
    out.set(key, row);
  }
  const size = (r: { full: number; register: number; held: number }) => r.full + r.register + r.held;
  return [...out.values()].sort((a, b) => Number(b.placed) - Number(a.placed) || size(b) - size(a));
}
