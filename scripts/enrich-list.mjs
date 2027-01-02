// Lists the projects worth enriching, from a RERA extract. `npm run enrich:list -- <extract folder> [out.json]`.
// The output defaults to .data/enrichment/worklist.json. Nothing else is read or written.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";

// The app's files leave ".ts" off their imports; Node does not.
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith(".") && context.parentURL?.endsWith(".ts") && !path.extname(specifier)) return next(`${specifier}.ts`, context);
    return next(specifier, context);
  },
});

const [dir, out = path.join(".data", "enrichment", "worklist.json")] = process.argv.slice(2);
if (!dir) {
  console.error("Give the extract folder.");
  process.exit(1);
}

const { workList } = await import("../lib/enrich/list.ts");
const rows = readFileSync(path.join(dir, "phases.ndjson"), "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l));
const list = workList(rows, new Date().toISOString().slice(0, 10));
mkdirSync(path.dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify(list, null, 2)}\n`);
console.log(`${list.length} projects written to ${out}.`);
