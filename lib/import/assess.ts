import { logChanges } from "../catalog";
import type { Query } from "../db";
import type { Boundary, Tier } from "../types";
import type { PhaseFacts } from "./extract";
import { checkPosition, middleRate, pointKey, pointOf, tierFor, TRUST, type Outline } from "./rules";

interface Row {
  id: number;
  node: string | null;
  node_set_by: string | null;
  tier: Tier;
  tier_set_by: string | null;
  held_reason: string | null;
  position_checked: boolean;
  phases: PhaseFacts[];
  review: { lat: number | null; lon: number | null; node: string | null; state: string; code: string | null; reason: string | null } | null;
}

/**
 * Whatever changes many projects in one transaction takes this first. Each locks projects in an order of its own,
 * and two at once could otherwise wait for each other for ever. Held until the transaction ends.
 *
 * The order for every writer, leaving out what it does not need:
 *   1. this lock   2. rows of nodes, `for no key update`   3. rows of projects   4. everything that hangs off a project
 * Nobody may take 1 while holding any of the others. Saving one project (changeWithin) takes 3 and 4 only. Setting
 * projects.node makes Postgres hold the area's row "for key share", which `for no key update` does not get in the way of.
 */
export const lockCatalogue = (q: Query) => q("select pg_advisory_xact_lock(727002)");

export const todayUtc = () => new Date().toISOString().slice(0, 10);

/**
 * Works out every imported project's position trust, node, tier and node rates again from what is stored. Runs at the
 * end of an import, and whenever staff confirm an outline or decide a position, so nobody has to import again.
 *
 * Leaves alone: a tier or node staff chose, a Full project, and projects.lat, lon, position_checked and published.
 * `source` goes in the change log. Projects in `fresh` were created just now, so nothing about them is a change.
 * Returns the ids it changed.
 */
export async function assess(q: Query, source: string, today = todayUtc(), fresh: ReadonlySet<number> = new Set()): Promise<number[]> {
  await lockCatalogue(q);
  await q("select set_config('navispaces.writer', 'import', true)");
  // The locks come first, in a statement of their own, so that what is read next is what the last staff save left.
  await q("select p.id from projects p where not p.sample order by p.id for update of p");
  const [rows, nodes] = [
    await q<Row>(
      `select p.id, p.node, p.node_set_by, p.tier, p.tier_set_by, p.held_reason, p.position_checked,
         (select jsonb_agg(f.facts order by h.sort, h.id) from phases h join register_filings f on f.phase_id = h.id where h.project_id = p.id) as phases,
         (select to_jsonb(v) from position_reviews v where v.project_id = p.id) as review
       from projects p
       where not p.sample and exists (select 1 from phases h join register_filings f on f.phase_id = h.id where h.project_id = p.id)
       order by p.id`,
    ),
    await q<{ slug: string; boundary: Boundary | null; boundary_status: string }>("select slug, boundary, boundary_status from nodes"),
  ];
  const outlines: Outline[] = nodes.map((n) => ({ slug: n.slug, boundary: n.boundary, confirmed: n.boundary_status === "confirmed" }));

  // How many projects sit on each point. Phases of one project sharing a point count once.
  const shared = new Map<string, number>();
  for (const r of rows) {
    const keys = new Set(r.phases.map(pointOf).flatMap((x) => (x.point ? [pointKey(x.point)] : [])));
    for (const k of keys) shared.set(k, (shared.get(k) ?? 0) + 1);
  }

  const projects: { id: number; node: string | null; tier: Tier; held_reason: string | null }[] = [];
  const reviews: Record<string, unknown>[] = [];
  for (const r of rows) {
    const c = checkPosition(r.phases, shared, outlines);
    const old = r.review;
    const samePoint = old !== null && old.lat === (c.point?.lat ?? null) && old.lon === (c.point?.lon ?? null);
    // A rejected pin stays rejected until the register offers a different one.
    const state = r.position_checked ? "accepted" : old?.state === "rejected" && samePoint ? "rejected" : c.code ? "waiting" : "trusted";
    const next = {
      project_id: r.id, lat: c.point?.lat ?? null, lon: c.point?.lon ?? null, node: c.node, state,
      code: c.code, reason: c.code && TRUST[c.code],
    };
    if (!old || !samePoint || old.node !== next.node || old.state !== next.state || old.code !== next.code || old.reason !== next.reason) reviews.push(next);

    const trusted = state === "trusted";
    // Once staff have checked the pin, its node was settled with it.
    const node = r.node_set_by || r.position_checked ? r.node : trusted ? c.node : null;
    const ruled = tierFor(r.phases, trusted || r.position_checked, today);
    const byStaff = r.tier === "full" || r.tier_set_by !== null;
    const tier = byStaff ? r.tier : ruled.tier;
    const held_reason = byStaff ? r.held_reason : ruled.reason;
    if (node === r.node && tier === r.tier && held_reason === r.held_reason) continue;
    projects.push({ id: r.id, node, tier, held_reason });
    if (!fresh.has(r.id)) {
      await logChanges(q, r.id, source, [{ field: "node", old: r.node, new: node }, { field: "tier", old: r.tier, new: tier }]);
    }
  }

  for (const part of batches(projects, 500)) {
    await q(
      `update projects p set node = x.node, tier = x.tier, held_reason = x.held_reason
       from jsonb_to_recordset($1::jsonb) as x(id int, node text, tier text, held_reason text) where p.id = x.id`,
      [JSON.stringify(part)],
    );
  }
  for (const part of batches(reviews, 500)) {
    await q(
      `insert into position_reviews (project_id, lat, lon, node, state, code, reason)
       select x.* from jsonb_to_recordset($1::jsonb) as x(project_id int, lat float8, lon float8, node text, state text, code text, reason text)
       on conflict (project_id) do update set lat = excluded.lat, lon = excluded.lon, node = excluded.node, state = excluded.state,
         code = excluded.code, reason = excluded.reason`,
      [JSON.stringify(part)],
    );
  }
  await rateNodes(q);
  return projects.map((p) => p.id);
}

export function* batches<T>(all: T[], size: number): Generator<T[]> {
  for (let i = 0; i < all.length; i += size) yield all.slice(i, i + size);
}

const RATE_SOURCE = "Registered sales, middle rate";

/**
 * What buyers paid in each node by year. Only projects known to be in the node count. Real figures replace a node's
 * invented ones altogether, so the two never share a chart.
 */
async function rateNodes(q: Query): Promise<void> {
  const rows = await q<{ node: string; year: number; rate: number; sales: number }>(
    `select p.node, extract(year from r.quarter)::int as year, r.rate, r.sales
     from registered_prices r join projects p on p.id = r.project_id where p.node is not null and not p.sample`,
  );
  const groups = new Map<string, typeof rows>();
  for (const r of rows) {
    const key = `${r.node} ${r.year}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const next = [...groups.values()].map((g) => ({ node: g[0].node, year: g[0].year, ...middleRate(g) }));
  const json = JSON.stringify(next);
  await q(
    `delete from node_rates n where
       (n.sales is not null and not exists (select 1 from jsonb_to_recordset($1::jsonb) as x(node text, year int) where x.node = n.node and x.year = n.year))
       or (n.sample and exists (select 1 from jsonb_to_recordset($1::jsonb) as x(node text) where x.node = n.node))`,
    [json],
  );
  await q(
    `insert into node_rates (node, year, rate, source, sales)
     select x.node, x.year, x.rate, $2, x.sales from jsonb_to_recordset($1::jsonb) as x(node text, year int, rate int, sales int)
     on conflict (node, year) do update set rate = excluded.rate, sales = excluded.sales, source = excluded.source
       where node_rates.sales is not null and (node_rates.rate, node_rates.sales) is distinct from (excluded.rate, excluded.sales)`,
    [json, RATE_SOURCE],
  );
}
