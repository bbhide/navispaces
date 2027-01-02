// Loads the invented projects into the Postgres at DATABASE_URL, for a demo or staging. `npm run db:sample`.
// It loads the real places too (load-reference.mjs), so that a fresh database needs only this.
// `npm run db:sample -- --remove` takes the projects out again, and the invented leads with everything
// they did, and leaves the places; without DATABASE_URL it does that to the embedded database in DATA_DIR (stop the app first). Real projects and leads are not touched either way. It says first how much it
// will delete, and with NODE_ENV=production it stops there unless --yes is given as well.
import { readFileSync } from "node:fs";
import pg from "pg";
import { connection } from "../lib/migrate.ts";
import { loadPlaces } from "./load-reference-data.mjs";
import { countSample, loadSample, removeSample } from "./load-sample-data.mjs";

const url = process.env.DATABASE_URL;
if (!url && process.argv.includes("--remove")) {
  // The embedded database in DATA_DIR. Stop the app first: only one program can have it open.
  const { existsSync } = await import("node:fs");
  const { registerHooks } = await import("node:module");
  const { fileURLToPath, pathToFileURL } = await import("node:url");
  const { requireDatabase } = await import("./require-database.mjs");
  registerHooks({
    resolve(specifier, context, next) {
      if (specifier.startsWith(".") && context.parentURL?.endsWith(".ts")) {
        const file = fileURLToPath(new URL(`${specifier}.ts`, context.parentURL));
        if (existsSync(file)) return next(pathToFileURL(file).href, context);
      }
      return next(specifier, context);
    },
  });
  requireDatabase();
  const { tx, closeDb } = await import("../lib/db.ts");
  try {
    await tx(async (t) => {
      const n = await countSample(t);
      console.log(`To delete: ${n.projects} sample projects, ${n.leads} sample leads with everything they did, ${n.rates} sample locality rates.`);
      if (process.env.NODE_ENV === "production" && !process.argv.includes("--yes")) throw new Error("Nothing was deleted. Add --yes to delete them.");
      const [{ n: real }] = await t("select count(*)::int as n from projects where not sample");
      // An empty embedded database fills itself with the sample again on the next request.
      if (!real) throw new Error("Nothing was deleted: there are no real projects, so the sample would load itself again.");
      const { projects, leads } = await removeSample(t);
      console.log(`Removed ${projects} sample projects and ${leads} sample leads.`);
    });
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  } finally {
    await closeDb();
  }
  process.exit();
}
if (!url) {
  console.error("Set DATABASE_URL. The embedded database loads the sample by itself when it is empty.");
  process.exit(1);
}
const read = (name) => JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url), "utf8"));

const client = new pg.Client(connection(url));
const q = async (text, params) => (await client.query(text, params)).rows;
try {
  await client.connect();
  const remove = process.argv.includes("--remove");
  await q("begin");
  if (remove) {
    const n = await countSample(q);
    console.log(`To delete: ${n.projects} sample projects, ${n.leads} sample leads with everything they did, ${n.rates} sample locality rates.`);
    if (process.env.NODE_ENV === "production" && !process.argv.includes("--yes")) throw new Error("Nothing was deleted. Add --yes to delete them.");
  }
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
