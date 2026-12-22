// Loads what is real whatever projects there are into the Postgres at DATABASE_URL: stations, schools and hospitals
// (data/places.json), and the areas with their draft outlines (data/node-boundaries.json), all from OpenStreetMap.
// `npm run db:reference`. deploy/update.sh runs it after the migrations. Safe to run again: it writes only what
// differs, and never an outline that staff drew or confirmed. A new area is not published by this.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { loadAreas } from "../lib/import/areas.ts";
import { connection } from "../lib/migrate.ts";
import { loadPlaces } from "./load-reference-data.mjs";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("Set DATABASE_URL. The embedded database loads its places by itself.");
  process.exit(1);
}
const file = (name) => fileURLToPath(new URL(`../data/${name}.json`, import.meta.url));

const client = new pg.Client(connection(url));
const q = async (text, params) => (await client.query(text, params)).rows;
try {
  await client.connect();
  await q("begin");
  const { added, removed } = await loadPlaces(q, JSON.parse(readFileSync(file("places"), "utf8")));
  await loadAreas(q, file("node-boundaries"));
  await q("commit");
  console.log(added || removed ? `Places: ${added} added, ${removed} removed.` : "Places are up to date.");
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {}); // ends an unfinished transaction too
}
