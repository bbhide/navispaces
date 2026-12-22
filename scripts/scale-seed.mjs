// Fills a development or test Postgres with 4,000 invented public projects, to measure pages at the size the site
// will reach.
//
//   DATABASE_URL=... node --experimental-strip-types --no-warnings scripts/scale-seed.mjs [count] [--force-sample]
//
// Every row is marked `sample`; running it again replaces them, and `npm run db:sample -- --remove` takes them out.
// It also loads the usual invented projects (area rates come with those) and the real places, and publishes every area, so
// that the projects are spread over all of them. Refuses in production unless --force-sample is given.
import { readFileSync } from "node:fs";
import pg from "pg";
import { connection } from "../lib/migrate.ts";
import { loadPlaces } from "./load-reference-data.mjs";
import { loadSample } from "./load-sample-data.mjs";

const url = process.env.DATABASE_URL;
const count = Number(process.argv.slice(2).find((a) => !a.startsWith("--")) ?? 4000);
if (!url || !Number.isInteger(count) || count < 1) {
  console.error(url ? "The count must be a whole number above 0." : "Set DATABASE_URL to a development or test database.");
  process.exit(1);
}
if (process.env.NODE_ENV === "production" && !process.argv.includes("--force-sample")) {
  console.error("This is production. Invented projects do not belong here. --force-sample overrides this.");
  process.exit(1);
}

const FIRST = ["Amberleaf", "Bluewren", "Cloudfern", "Dewpetal", "Eventide", "Fernhollow", "Goldfinch", "Hazelmere", "Inkwater", "Jadewind",
  "Kestrel", "Lanternwood", "Mistral", "Nightjar", "Ochre", "Pebblebrook", "Quillstone", "Rainmark", "Saltgrass", "Tamarisk"];
const SECOND = ["Court", "Heights", "Residency", "Terraces", "Gardens", "Vista", "Enclave", "Towers", "Park", "Square"];
const FIRMS = ["Homes", "Realty", "Spaces", "Builders"];
const STATUS = ["new-launch", "under-construction", "under-construction", "ready"];
const AMENITIES = ["Clubhouse", "Swimming pool", "Gym", "Children's play area", "Landscaped garden", "Jogging track", "Covered parking", "24x7 security"];

// Always the same numbers, so two measurements are of the same data.
let state = 20260101;
const random = () => ((state = (state * 48271) % 2147483647) / 2147483647);
const between = (a, b) => a + Math.floor(random() * (b - a + 1));
const pick = (list) => list[Math.floor(random() * list.length)];
const month = (y, m) => `${y}-${String(m).padStart(2, "0")}-01`;
const today = new Date().toISOString().slice(0, 10);

function invent(i, node) {
  const first = pick(FIRST);
  const name = `${first} ${pick(SECOND)} ${i}`;
  const rate = between(75, 220) * 100;
  const status = pick(STATUS);
  const towers = between(1, 8), floors = between(7, 45);
  return {
    slug: `${name.toLowerCase().replaceAll(" ", "-")}-${node.slug}`,
    node: node.slug,
    // Within about 2 km of the area's middle.
    lat: node.lat + (random() - 0.5) * 0.036, lon: node.lon + (random() - 0.5) * 0.036,
    name, developer: `${pick(FIRST)} ${pick(FIRMS)} (invented)`, status,
    possession: status === "ready" ? month(between(2021, 2025), between(1, 12)) : month(between(2027, 2032), between(1, 12)),
    towers, floors, units: towers * floors * 4, rate,
    rera_no: `SAMPLE-${String(i).padStart(6, "0")}`,
    amenities: AMENITIES.filter(() => random() < 0.6),
    configs: [1, 2, 3].filter((b) => b === 2 || random() < 0.7).flatMap((bhk) =>
      [0, between(40, 90)].map((more, k) => {
        const carpet = 150 + bhk * 250 + more;
        return { bhk, carpet, price: carpet * rate, rent: Math.round((carpet * rate * 0.03) / 12 / 500) * 500, sort: bhk * 10 + k };
      })),
    points: [2023, 2024, 2025].map((y, k) => ({ on_date: month(y, 1), rate: Math.round(rate * (0.82 + k * 0.06)) })),
    paid: [1, 4, 7, 10].map((m) => ({ quarter: month(2025, m), rate: Math.round(rate * (0.9 + random() * 0.1)), sales: between(1, 30) })),
  };
}

const read = (name) => JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url), "utf8"));
const client = new pg.Client(connection(url));
const q = async (text, params) => (await client.query(text, params)).rows;
try {
  await client.connect();
  await q("begin");
  await loadPlaces(q, read("places"));
  await loadSample(q, { projects: read("projects"), connectivity: read("connectivity"), trend: read("locality-trend") });
  // The import adds these areas on a real database. Here they are needed before it has run.
  await q(
    `insert into nodes (slug, name, sort, lat, lon)
     select x.slug, x.name, x.sort, x.lat, x.lon from jsonb_to_recordset($1::jsonb) as x(slug text, name text, sort int, lat float8, lon float8)
     on conflict (slug) do nothing`,
    [JSON.stringify(read("node-boundaries").nodes)],
  );
  const nodes = await q("update nodes set published = true returning slug, lat, lon");
  nodes.sort((a, b) => (a.slug < b.slug ? -1 : 1));
  const all = Array.from({ length: count }, (_, i) => invent(i + 1, nodes[i % nodes.length]));

  const ids = new Map((await q(
    `insert into projects (slug, node, tier, published, sample, lat, lon, position_checked)
     select x.slug, x.node, 'full', true, true, x.lat, x.lon, true
     from jsonb_to_recordset($1::jsonb) as x(slug text, node text, lat float8, lon float8) returning id, slug`,
    [JSON.stringify(all)],
  )).map((r) => [r.slug, r.id]));
  for (const p of all) p.id = ids.get(p.slug);
  const rows = JSON.stringify(all);
  const nested = (key) => JSON.stringify(all.flatMap((p) => p[key].map((x) => ({ ...x, id: p.id }))));

  await q(
    `insert into project_register (project_id, name, developer, status, possession, towers, floors, units, lat, lon, read_on)
     select x.id, x.name, x.developer, x.status, x.possession, x.towers, x.floors, x.units, x.lat, x.lon, $2::date
     from jsonb_to_recordset($1::jsonb) as x(id int, name text, developer text, status text, possession date, towers int, floors int, units int, lat float8, lon float8)`,
    [rows, today],
  );
  await q(
    `insert into project_staff (project_id, rate_per_sqft, floor_rise, floor_rise_from, parking, other_charges, maintenance_per_sqft, amenities, price_source, last_checked)
     select x.id, x.rate, 50, 5, 400000, 250000, 6, x.amenities, 'Invented for a size test', $2::date
     from jsonb_to_recordset($1::jsonb) as x(id int, rate int, amenities jsonb)`,
    [rows, today],
  );
  await q(
    `with x as (select * from jsonb_to_recordset($1::jsonb) as x(id int, rera_no text, developer text, possession date, towers int, floors int, units int)),
       h as (insert into phases (project_id, rera_no) select id, rera_no from x returning id, project_id)
     insert into phase_register (phase_id, promoter, qr_url, possession, towers, floors, units, read_on)
     select h.id, x.developer, 'https://maharera.maharashtra.gov.in/', x.possession, x.towers, x.floors, x.units, $2::date
     from h join x on x.id = h.project_id`,
    [rows, today],
  );
  await q(
    `insert into configurations (project_id, bhk, carpet, price, rent, sort)
     select id, bhk, carpet, price, rent, sort from jsonb_to_recordset($1::jsonb) as x(id int, bhk int, carpet float8, price int, rent int, sort int)`,
    [nested("configs")],
  );
  await q(
    `insert into price_points (project_id, on_date, rate, source)
     select id, on_date, rate, 'Invented for a size test' from jsonb_to_recordset($1::jsonb) as x(id int, on_date date, rate int)`,
    [nested("points")],
  );
  await q(
    `insert into registered_prices (project_id, quarter, rate, sales)
     select id, quarter, rate, sales from jsonb_to_recordset($1::jsonb) as x(id int, quarter date, rate int, sales int)`,
    [nested("paid")],
  );
  await q("commit");
  await q("analyze");
  console.log(`Added ${all.length} invented projects in ${nodes.length} areas.`);
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {}); // ends an unfinished transaction too
}
