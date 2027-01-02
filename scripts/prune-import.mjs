// Deletes imported projects that the import would no longer bring in: not homes under construction with a
// registration in force (inScope in lib/import/rules.ts). `npm run import:prune`.
//
//   npm run import:prune             says how many would go. Deletes nothing
//   npm run import:prune -- --yes    deletes them
//
// A project that is public, or that staff or a buyer have done anything to, is kept. Invented sample projects are not
// looked at. Uses DATABASE_URL, or the embedded database in DATA_DIR; stop the app first in the embedded case, and
// copy the database before --yes: there is no undo but importing with --everything.
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { requireDatabase } from "./require-database.mjs";

// As in import-rera.mjs: the app's files leave ".ts" off their imports.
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
const unknown = args.find((a) => a !== "--yes");
if (unknown) {
  console.error(`Unknown option ${unknown}.`);
  process.exit(1);
}
requireDatabase();

const { prune } = await import("../lib/import/prune.ts");
const { closeDb } = await import("../lib/db.ts");
try {
  const write = args.includes("--yes");
  const r = await prune({ write, by: "scripts/prune-import.mjs" });
  console.log(`${r.projects} real projects: ${r.inScope} are homes under construction, ${r.outOfScope} are not.`);
  console.log(`Of those ${r.outOfScope}, ${r.kept} are kept because someone has published, edited or saved them.`);
  console.log(write ? `Deleted ${r.deleted}.` : `${r.outOfScope - r.kept} would be deleted. Nothing was. Add --yes to delete them.`);
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
} finally {
  await closeDb();
}
