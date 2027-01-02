// Imports an extract from RERA Inspector (integrations/rera-inspector/README.md).
//
//   node --experimental-strip-types --disable-warning=ExperimentalWarning scripts/import-rera.mjs <folder> [--dry-run] [--accept-fall]
//
// The folder defaults to RERA_EXTRACT_DIR. Writes to the Postgres at DATABASE_URL, or to the embedded database in
// DATA_DIR; stop the app first in the embedded case. Exits with 1 when the run is refused or fails. --accept-fall
// imports although the registrations fell by more than 10% since the last run: use it only once the fall is known to
// be real. It is kept with the run and in the audit list. Only homes under construction are brought in (inScope in
// lib/import/rules.ts); --everything also creates the rest, held.
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { requireDatabase } from "./require-database.mjs";

// The import is part of the app, whose files leave ".ts" off their imports as Next allows. Node does not.
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith(".") && context.parentURL?.endsWith(".ts")) {
      const file = fileURLToPath(new URL(`${specifier}.ts`, context.parentURL));
      if (existsSync(file)) return next(pathToFileURL(file).href, context);
    }
    if (specifier === "next/cache") return next("next/cache.js", context);
    return next(specifier, context);
  },
});

const args = process.argv.slice(2);
const dir = args.find((a) => !a.startsWith("--")) ?? process.env.RERA_EXTRACT_DIR;
const unknown = args.find((a) => a.startsWith("--") && a !== "--dry-run" && a !== "--accept-fall" && a !== "--everything");
if (!dir || unknown) {
  console.error(unknown ? `Unknown option ${unknown}.` : "Give the extract folder, or set RERA_EXTRACT_DIR.");
  process.exit(1);
}
requireDatabase();

const { runImport } = await import("../lib/import/run.ts");
const { closeDb } = await import("../lib/db.ts");
try {
  const started = Date.now();
  const r = await runImport({ dir, dryRun: args.includes("--dry-run"), acceptFall: args.includes("--accept-fall"), everything: args.includes("--everything"), startedBy: "script" });
  console.log(`Run ${r.id}${args.includes("--dry-run") ? " (dry run, nothing kept)" : ""}: ${r.status} in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  if (r.refused_reason) console.error(r.refused_reason);
  if (r.status === "done") {
    console.log(`Registrations: ${r.created} created, ${r.changed} changed, ${r.unchanged} unchanged, ${r.bad} bad rows.`);
    console.log(`Projects created: ${r.projects_created}. Price quarters changed: ${r.prices_changed}.`);
  } else process.exitCode = 1;
  for (const n of r.notes) console.log(n);
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
} finally {
  await closeDb();
}
