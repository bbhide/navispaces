// Loads the invented projects into the Postgres at DATABASE_URL, for a demo or staging. `npm run db:sample`.
// `npm run db:sample -- --remove` takes them out again. Real projects are not touched either way.
import { readFileSync } from "node:fs";
import pg from "pg";
import { connection } from "../lib/migrate.ts";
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
  const n = remove
    ? await removeSample(q)
    : await loadSample(q, { projects: read("projects"), places: read("places"), connectivity: read("connectivity"), trend: read("locality-trend") });
  await q("commit");
  console.log(`${remove ? "Removed" : "Loaded"} ${n} sample projects.`);
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {}); // ends an unfinished transaction too
}
