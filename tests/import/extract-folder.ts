import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const FIXTURE = path.join(process.cwd(), "integrations/rera-inspector/fixture");
const FILES = ["phases", "buildings", "unit_mix", "possession_revisions", "progress", "prices", "locality_prices"] as const;
export type Row = Record<string, unknown>;
export type Files = Record<(typeof FILES)[number], Row[]>;

export const fixture = (): Files =>
  Object.fromEntries(FILES.map((f) => [f, readFileSync(path.join(FIXTURE, `${f}.ndjson`), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l))])) as Files;

/** Writes an extract folder with a manifest that matches it, and returns its path. `manifest` overrides parts of it. */
export function folder(files: Files, manifest: Row = {}): string {
  const dir = mkdtempSync(path.join(tmpdir(), "extract-"));
  const listed = FILES.map((f) => {
    const body = files[f].map((r) => `${JSON.stringify(r)}\n`).join("");
    writeFileSync(path.join(dir, `${f}.ndjson`), body);
    return { name: `${f}.ndjson`, rows: files[f].length, sha256: createHash("sha256").update(body).digest("hex") };
  });
  writeFileSync(path.join(dir, "manifest.json"), JSON.stringify({
    extract: "navispaces_extract", version: 1, generated_at: "2026-12-23T00:00:00Z", synthetic: true, files: listed, ...manifest,
  }));
  return dir;
}

/** `n` copies of the first registration, each a project of its own at its own point. */
export function many(n: number): Files {
  const files = fixture();
  const [one] = files.phases;
  return {
    phases: Array.from({ length: n }, (_, i) => ({
      ...one, registration_no: `P888${String(i).padStart(8, "0")}`, project_key: `many-${i}`, project_name: `Sample Many ${i}`, lat: 19.04 + i / 10_000,
    })),
    buildings: [], unit_mix: [], possession_revisions: [], progress: [], prices: [], locality_prices: [],
  };
}
