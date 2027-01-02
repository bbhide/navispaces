// One-off bulk steps for bringing imported projects onto the site, each as staff would do it in admin, and audited.
//
//   npm run catalogue:open -- areas        confirms every draft area outline (as /admin/areas/map does)
//   npm run catalogue:open -- show-areas   makes every area with a confirmed outline public, so its projects can be
//   npm run catalogue:open -- positions    accepts the positions that fall inside confirmed outlines, area by area
//   npm run catalogue:open -- publish      switches on every project with nothing blocking it; --dry-run only counts
//
// Several steps can be given; they run in that order. Uses DATABASE_URL, or the embedded database in DATA_DIR; stop
// the app first in the embedded case, and copy the database before.
import { existsSync, readFileSync, statSync } from "node:fs";
import { registerHooks } from "node:module";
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
const STEPS = ["areas", "show-areas", "positions", "publish"];
const steps = STEPS.filter((s) => args.includes(s));
const unknown = args.find((a) => !STEPS.includes(a) && a !== "--dry-run");
if (unknown || !steps.length) {
  console.error(unknown ? `Unknown option ${unknown}.` : `Say which steps: ${STEPS.join(", ")}.`);
  process.exit(1);
}
requireDatabase();

const staff = { email: "scripts/open-catalogue.mjs" };
const { closeDb } = await import("../lib/db.ts");
try {
  if (steps.includes("areas")) {
    const { confirmDrafts } = await import("../lib/admin/areas.ts");
    const r = await confirmDrafts(staff);
    console.log(`Confirmed ${r.confirmed.length} outlines. ${r.trusted} positions are now inside one.`);
  }
  if (steps.includes("show-areas")) {
    const { listAreas, saveArea } = await import("../lib/admin/areas.ts");
    const hidden = (await listAreas()).filter((a) => !a.published && a.boundary && a.boundary_status === "confirmed");
    for (const a of hidden) await saveArea(staff, a.slug, { published: true });
    console.log(`Made ${hidden.length} areas public.`);
  }
  if (steps.includes("positions")) {
    const { acceptTrusted, trustedBatch, trustedBatches } = await import("../lib/import/review.ts");
    let total = 0;
    for (const { slug } of await trustedBatches()) {
      const batch = await trustedBatch(slug);
      if (batch) total += (await acceptTrusted(staff, { area: slug, key: batch.key })).accepted;
    }
    console.log(`Accepted ${total} positions.`);
  }
  if (steps.includes("publish")) {
    const { adminProjects } = await import("../lib/catalog.ts");
    const { setPublished } = await import("../lib/admin/projects.ts");
    const { together } = await import("../lib/admin/save.ts");
    const ready = (await adminProjects()).filter((p) => !p.sample && !p.published && !p.reasons.length);
    if (args.includes("--dry-run")) console.log(`${ready.length} projects would be published. Nothing was.`);
    else {
      let done = 0;
      await together(async () => {
        for (const p of ready) {
          await setPublished(staff, p.slug, true).then(() => done++, (e) => console.log(`  ${p.slug}: ${e.message}`));
        }
      });
      console.log(`Published ${done} of ${ready.length} projects.`);
    }
  }
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
} finally {
  await closeDb();
}
