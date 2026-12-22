import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { RULES } from "./rules";

/** Reads and checks one extract folder. The format is in integrations/rera-inspector/README.md. */

/** The run stops before anything is written. The message is shown to staff. */
export class Refused extends Error {}

const registration = z.string().trim().toUpperCase().regex(/^(P\d{11}|P[A-Z]\d{13})$/, "not a MahaRERA number");
const count = z.number().int().nonnegative().nullable();
const positive = z.number().int().positive();
const text = z.string().trim().transform((v) => v || null).nullable();
const date = z.iso.date();
const link = z.url({ protocol: /^https$/ }).nullable(); // these become links and QR codes
const flag = z.boolean().nullable();

const phase = z
  .object({
    registration_no: registration,
    project_key: z.string().trim().min(1),
    project_name: z.string().trim().min(1),
    phase_name: text,
    promoter_name: text,
    brand_name: text,
    project_type: text,
    status: text,
    is_lapsed: flag,
    is_deregistered: flag,
    is_in_abeyance: flag,
    completion_evidence: text,
    registration_date: date.nullable(),
    original_completion_date: date.nullable(),
    current_completion_date: date.nullable(),
    tower_count: count,
    max_floors_proposed: count,
    max_floors_sanctioned: count,
    total_units: count,
    residential_units: count,
    non_residential_units: count,
    sold_units: count,
    locality: text,
    taluka: text,
    pincode: text,
    region: text,
    lat: z.number().min(-90).max(90).nullable(),
    lng: z.number().min(-180).max(180).nullable(),
    geo_source: text,
    geo_confidence: text,
    pin_audit_verdict: text,
    verified_lat: z.number().min(-90).max(90).nullable(),
    verified_lng: z.number().min(-180).max(180).nullable(),
    maharera_url: link,
    rera_inspector_url: link,
    read_at: z.iso.datetime({ offset: true }).nullable(),
  })
  .refine((p) => (p.lat === null) === (p.lng === null), "half a position");

const FILES = {
  phases: phase,
  buildings: z.object({ registration_no: registration, building_name: text, total_units: count, residential_units: count }),
  unit_mix: z.object({
    registration_no: registration,
    unit_type: text,
    is_residential: flag,
    total_units: count,
    sold_units: count,
    carpet_min_sqft: z.number().positive().nullable(),
    carpet_max_sqft: z.number().positive().nullable(),
  }),
  possession_revisions: z.object({ registration_no: registration, seq: positive, original_date: date.nullable(), revised_date: date.nullable() }),
  progress: z.object({ registration_no: registration, avg_pct: z.number().min(0).max(100).nullable() }),
  prices: z.object({ registration_no: registration, quarter: date, sales_count: positive, median_rate_psf: z.number().positive().transform(Math.round) }),
  locality_prices: z.object({ scope_kind: z.string(), scope_key: z.string(), quarter: date, n_sales: positive, median_rate_psf: z.number().positive() }),
} as const;

type FileName = keyof typeof FILES;
export type PhaseFacts = z.output<typeof phase>;
export interface BadRow { file: string; line: number; why: string }
export type Extract = { [K in FileName]: z.output<(typeof FILES)[K]>[] } & { generatedAt: string; bad: BadRow[] };

const manifest = z.object({
  extract: z.literal("navispaces_extract"),
  version: z.literal(1),
  generated_at: z.iso.datetime({ offset: true }),
  synthetic: z.boolean(),
  files: z.array(z.object({ name: z.string(), rows: z.number().int().nonnegative(), sha256: z.string() })),
});

export async function readExtract(dir: string): Promise<Extract> {
  const load = (name: string) =>
    readFile(path.join(dir, name)).catch(() => {
      throw new Refused(`${name} is missing from the extract folder.`);
    });
  let raw: unknown;
  try {
    raw = JSON.parse((await load("manifest.json")).toString("utf8"));
  } catch (e) {
    if (e instanceof Refused) throw e;
    throw new Refused("manifest.json is not valid JSON.");
  }
  const m = manifest.safeParse(raw);
  if (!m.success) throw new Refused(`manifest.json is not a version 1 extract: ${why(m.error)}.`);
  // Invented projects must never reach the real site.
  if (m.data.synthetic && process.env.DATABASE_URL) throw new Refused("This extract is invented test data, so it cannot go into a real database.");

  const bad: BadRow[] = [];
  const out: Record<string, unknown[]> = {};
  for (const name of Object.keys(FILES) as FileName[]) {
    const file = `${name}.ndjson`;
    const listed = m.data.files.find((f) => f.name === file);
    if (!listed) throw new Refused(`manifest.json does not list ${file}.`);
    const body = await load(file);
    if (createHash("sha256").update(body).digest("hex") !== listed.sha256) throw new Refused(`${file} does not match its checksum. The copy may be incomplete.`);
    const lines = body.toString("utf8").split("\n").filter((l) => l.trim());
    if (lines.length !== listed.rows) throw new Refused(`${file} has ${lines.length} rows; the manifest says ${listed.rows}.`);

    const good: unknown[] = [];
    const seen = new Set<string>();
    let failed = 0;
    lines.forEach((line, i) => {
      const reason = add(line);
      if (!reason) return;
      failed++;
      bad.push({ file, line: i + 1, why: reason });
    });
    function add(line: string): string | null {
      let json: unknown;
      try {
        json = JSON.parse(line);
      } catch {
        return "not valid JSON";
      }
      const row = FILES[name].safeParse(json);
      if (!row.success) return why(row.error);
      const key = keyOf(name, row.data);
      if (key !== null && seen.has(key)) return `${key} appears twice`;
      if (key !== null) seen.add(key);
      good.push(row.data);
      return null;
    }
    if (failed > lines.length * RULES.maxBad) {
      const first = bad.find((b) => b.file === file)!;
      throw new Refused(`${failed} of ${lines.length} rows in ${file} are bad, more than ${RULES.maxBad * 100}%. The first is line ${first.line}: ${first.why}.`);
    }
    out[name] = good;
  }
  return { ...(out as unknown as Extract), generatedAt: m.data.generated_at, bad };
}

/** What may appear only once in a file. */
function keyOf(name: FileName, row: Record<string, unknown>): string | null {
  if (name === "phases" || name === "progress") return String(row.registration_no);
  if (name === "prices") return `${row.registration_no} ${row.quarter}`;
  if (name === "possession_revisions") return `${row.registration_no} ${row.seq}`;
  return null;
}

function why(e: z.ZodError): string {
  const i = e.issues[0];
  return `${i.path.join(".") || "row"}: ${i.message}`;
}
