// Loads the invented projects into the Postgres at DATABASE_URL, for a demo or staging. `npm run db:sample`.
// It loads the real places too (load-reference.mjs), so that a fresh database needs only this.
// `npm run db:sample -- --remove` takes the projects out again, and the invented leads with everything
// they did, and leaves the places. Real projects and leads are not touched either way.
import { readFileSync } from "node:fs";
import pg from "pg";
import { connection } from "../lib/migrate.ts";
import { loadPlaces } from "./load-reference-data.mjs";
import { loadSample, removeSample } from "./load-sample-data.mjs";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("Set DATABASE_URL. The embedded database loads the sample by itself when it is empty.");
  process.exit(1);
}
const read = (name) => JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url), "utf8"));

const client = new pg.Client(connection(url));
const q = async (text, params) => (await client.query(text, params)).rows;
try {
  await client.connect();
  await q("begin");
  const remove = process.argv.includes("--remove");
  if (!remove) await loadPlaces(q, read("places"));
  const { projects, leads } = remove
    ? await removeSample(q)
    : { leads: 0, projects: await loadSample(q, { projects: read("projects"), connectivity: read("connectivity"), trend: read("locality-trend") }) };
  await q("commit");
  console.log(remove ? `Removed ${projects} sample projects and ${leads} sample leads.` : `Loaded ${projects} sample projects.`);
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {}); // ends an unfinished transaction too
}
