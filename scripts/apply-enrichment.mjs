// Adds developer-sourced details and pictures to imported projects (lib/enrich/apply.ts). `npm run enrich:apply`.
//
//   npm run enrich:apply -- [folder] [--dry-run]
//
// The folder defaults to enrichment inside DATA_DIR, or .data/enrichment. Uses DATABASE_URL, or the embedded database
// in DATA_DIR; stop the app first in the embedded case. Pictures go where uploads go (lib/storage.ts).
import { existsSync, readFileSync, statSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { requireDatabase } from "./require-database.mjs";

// As in import-rera.mjs: the app's files leave ".ts" off their imports. This one also reaches files that use "@/".
const root = new URL("../", import.meta.url);
const isFile = (url) => existsSync(url) && statSync(url).isFile();
registerHooks({
  resolve(specifier, context, next) {
    const base = specifier.startsWith("@/") ? new URL(specifier.slice(2), root)
      : specifier.startsWith(".") && context.parentURL?.endsWith(".ts") ? new URL(specifier, context.parentURL) : null;
    if (base) {
      const found = [".ts", ".tsx", "/index.ts", ""].map((end) => pathToFileURL(fileURLToPath(base) + end)).find(isFile);
      if (found) return next(found.href, context);
    }
    if (specifier === "next/cache" || specifier === "next/headers") return next(`${specifier}.js`, context);
    return next(specifier, context);
  },
  // Some of those files import JSON without saying it is JSON, which Node insists on.
  load(url, context, next) {
    if (url.startsWith(root.href) && url.endsWith(".json") && !url.includes("/node_modules/"))
      return { format: "module", source: `export default ${readFileSync(new URL(url), "utf8")}`, shortCircuit: true };
    return next(url, context);
  },
});

const args = process.argv.slice(2);
const unknown = args.find((a) => a.startsWith("--") && a !== "--dry-run");
if (unknown) {
  console.error(`Unknown option ${unknown}.`);
  process.exit(1);
}
requireDatabase();

const { applyEnrichment, enrichmentDir } = await import("../lib/enrich/apply.ts");
const { closeDb } = await import("../lib/db.ts");
try {
  const dir = path.resolve(args.find((a) => !a.startsWith("--")) ?? enrichmentDir());
  const dryRun = args.includes("--dry-run");
  const r = await applyEnrichment({ dir, by: "scripts/apply-enrichment.mjs", dryRun });
  console.log(`${r.bundles} files${dryRun ? " (dry run, nothing kept)" : ""}: ${r.applied} changed, ${r.unchanged} unchanged, ${r.skipped.length} skipped. Pictures: ${r.images}.`);
  for (const s of r.skipped) console.log(`  ${s.file}: ${s.why}`);
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
} finally {
  await closeDb();
}
