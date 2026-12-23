/**
 * Puts the invented projects from data/ into the catalogue tables, marked `sample`. Used by scripts/load-sample.mjs
 * (by hand) and by lib/catalog.ts (by itself, on an empty local database). Facts go in the table their real
 * counterpart would: what MahaRERA holds in the register tables, the rest in the staff tables.
 *
 * @typedef {<T = Record<string, unknown>>(text: string, params?: unknown[]) => Promise<T[]>} Query
 * @param {Query} q bound to a transaction
 * @param {{ projects: any[], connectivity: any, trend: any }} data
 */
export async function loadSample(q, { projects, connectivity, trend }) {
  await q("delete from projects where sample");
  let loaded = 0;
  for (const p of projects) {
    // A real project already at this address is left alone.
    const [row] = await q(
      `insert into projects (slug, node, tier, published, sample, lat, lon, position_checked)
       values ($1, $2, 'full', true, true, $3, $4, true) on conflict (slug) do nothing returning id`,
      [p.slug, p.node, p.lat, p.lon],
    );
    if (!row) continue;
    const id = row.id;
    loaded++;
    await q(
      `insert into project_register (project_id, name, developer, status, possession, towers, floors, units, lat, lon, read_on)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [id, p.name, p.developer, p.status, `${p.possession}-01`, p.towers, p.floors, p.units, p.lat, p.lon, p.lastChecked],
    );
    await q(
      `insert into project_staff (project_id, rate_per_sqft, floor_rise, floor_rise_from, parking, other_charges,
         maintenance_per_sqft, amenities, tour3d, price_source, last_checked)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        id, p.ratePerSqft, p.floorRise, p.floorRiseFrom, p.parking, p.otherCharges,
        p.maintenancePerSqft, JSON.stringify(p.amenities), p.tour3d === true, p.priceSource, p.lastChecked,
      ],
    );
    const [phase] = await q("insert into phases (project_id, rera_no) values ($1, $2) returning id", [id, p.reraNo]);
    await q(
      `insert into phase_register (phase_id, promoter, qr_url, possession, towers, floors, units, read_on)
       values ($1, $2, 'https://maharera.maharashtra.gov.in/', $3, $4, $5, $6, $7)`,
      [phase.id, p.developer, `${p.possession}-01`, p.towers, p.floors, p.units, p.lastChecked],
    );
    await q(
      `insert into configurations (project_id, bhk, carpet, price, rent, sort)
       select $1, x.bhk, x.carpet, x.price, x.rent, x.sort
       from jsonb_to_recordset($2::jsonb) as x(bhk int, carpet float8, price int, rent int, sort int)`,
      [id, JSON.stringify(p.configs.map((c, sort) => ({ ...c, sort })))],
    );
    await q(
      `insert into price_points (project_id, on_date, rate, source)
       select $1, x.on_date, x.rate, $3 from jsonb_to_recordset($2::jsonb) as x(on_date date, rate int)`,
      [id, JSON.stringify(p.priceHistory.map((h) => ({ on_date: `${h.date}-01`, rate: h.rate }))), p.priceSource],
    );
    const c = connectivity.projects[p.slug];
    if (c) {
      await q("insert into project_connectivity (project_id, roads, drives) values ($1, $2, $3)", [id, JSON.stringify(c.roads), JSON.stringify(c.drives)]);
    }
  }

  const rates = Object.entries(trend.nodes).flatMap(([node, points]) => points.map((t) => ({ node, year: t.year, rate: t.rate })));
  await q(
    `insert into node_rates (node, year, rate, source, sample)
     select x.node, x.year, x.rate, $2, true from jsonb_to_recordset($1::jsonb) as x(node text, year int, rate int)
     where exists (select 1 from nodes n where n.slug = x.node)
     on conflict (node, year) do nothing`,
    [JSON.stringify(rates), trend.label],
  );
  return loaded;
}

/**
 * What removeSample would delete.
 * @param {Query} q
 * @returns {Promise<{ projects: number, leads: number, rates: number }>}
 */
export async function countSample(q) {
  const [row] = await q(
    `select (select count(*)::int from projects where sample) as projects, (select count(*)::int from leads where is_sample) as leads,
            (select count(*)::int from node_rates where sample) as rates`);
  return row;
}

/**
 * Takes the invented projects, locality rates and leads out again. A lead's browsers, events, saved list, alerts,
 * notes, callbacks and sign-ins go with it. Its consent record would stay without a name on it, so that goes first.
 * A real person's rows are not touched, except where they saved an invented project, which is then gone.
 * @param {Query} q
 * @returns {Promise<{ projects: number, leads: number }>}
 */
export async function removeSample(q) {
  await q("delete from consent_log where lead_id in (select id from leads where is_sample)");
  const leads = (await q("delete from leads where is_sample returning id")).length;
  await q("delete from node_rates where sample");
  return { projects: (await q("delete from projects where sample returning id")).length, leads };
}
