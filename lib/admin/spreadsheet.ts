import { createHash, randomUUID } from "node:crypto";
import { audit } from "@/lib/audit";
import { q, tx, type Query } from "@/lib/db";
import type { Staff } from "@/lib/staff";
import { date, number, required, today } from "./fields";
import { parse, Refusal } from "./http";
import { lockCatalogue } from "@/lib/import/assess";
import { addPhase, addPrice, configsBody, factsBody, insertProject, newProjectBody, setConfigs, setFacts, setNode, type Facts } from "./projects";
import { changeWithin, refresh, type FieldChange, type Touched } from "./save";
import { readSheetFile, type SheetRow } from "./sheet-file";

/**
 * The project spreadsheet: one row per project, staff-owned fields only. The preview runs the very code that applies
 * the sheet and then undoes it, so what staff confirm is what happens.
 */

/** The template's columns. The page shows this list, and the reader refuses any other column. */
export const COLUMNS: { key: string; help: string }[] = [
  { key: "slug", help: "The project's address on our site, such as example-heights-panvel. Leave empty to match by MahaRERA number, or to add a new project." },
  { key: "maharera_no", help: "Registration number. Separate several with a semicolon. Needed for a new project." },
  { key: "name", help: "Needed for a new project." },
  { key: "developer", help: "The brand buyers know. Needed for a new project." },
  { key: "area", help: "An area already in the Areas list, by name." },
  { key: "status", help: "new-launch, under-construction or ready." },
  { key: "possession", help: "Month, as YYYY-MM." },
  { key: "towers", help: "Whole number." },
  { key: "floors", help: "Whole number." },
  { key: "units", help: "Number of homes." },
  { key: "rate_per_sqft", help: "Asking rate in rupees per sq ft of carpet. A new rate is recorded as a price change, so it needs a price source. A spreadsheet cannot correct a rate already recorded for the same day: do that on the project's own page, under Record a price change." },
  { key: "price_source", help: "Where the price comes from, such as a cost sheet and its date." },
  { key: "last_checked", help: "The day the price was checked, as YYYY-MM-DD. Today when a new rate is given without a date." },
  { key: "floor_rise", help: "Rupees per sq ft for each floor." },
  { key: "floor_rise_from", help: "The first floor with a rise." },
  { key: "parking", help: "Rupees." },
  { key: "other_charges", help: "Rupees." },
  { key: "maintenance_per_sqft", help: "Rupees per sq ft a month." },
  { key: "flats", help: "BHK | carpet sq ft | price | monthly rent, with a semicolon between flats: 2|650|7800000|25000; 3|900|10800000. Rent can be left out. This replaces the whole list." },
  { key: "amenities", help: "Separate with semicolons. This replaces the whole list." },
  { key: "description", help: "Plain text." },
];
export const MAX_ROWS = 500;
export const MAX_SHEET_BYTES = 1024 * 1024;

export interface PlanRow {
  line: number; // as numbered in the spreadsheet program
  action: "create" | "change" | "same" | "error";
  slug: string | null;
  name: string | null;
  changes: FieldChange[];
  errors: string[];
}
export interface Preview { id: string; file: string; rows: PlanRow[]; errors: number }

export const templateCsv = () => `\uFEFF${COLUMNS.map((c) => c.key).join(",")}\r\n`;

const PLAIN: (keyof Facts & string)[] = [
  "name", "developer", "status", "possession", "towers", "floors", "units", "floor_rise", "floor_rise_from", "parking",
  "other_charges", "maintenance_per_sqft", "amenities", "description", "price_source",
];
const rateField = number("The rate", 1000, 200_000);
const checkedField = date("Last checked");
const reraField = newProjectBody.shape.rera_no;

/** An empty cell leaves the value alone. A single hyphen clears it. */
function cell(row: SheetRow, key: string): string | null | undefined {
  const v = row.cells[key]?.trim();
  return !v ? undefined : v === "-" ? null : v;
}

function flats(text: string) {
  return text.split(";").filter((f) => f.trim()).map((f) => {
    const parts = f.split("|").map((x) => x.trim());
    if (parts.length < 3 || parts.length > 4) throw new Refusal(`Flats: "${f.trim()}" should be BHK | carpet | price | rent.`);
    const [bhk, carpet, price, rent] = parts;
    return { bhk, carpet, price, rent };
  });
}

async function applyRow(run: Query, staff: Pick<Staff, "email">, row: SheetRow): Promise<{ plan: PlanRow; touched: Touched; id: number }> {
  if (row.errors.length) throw new Refusal(row.errors[0], 400, row.errors);

  // Everything typed is checked before anything is written, and all of what is wrong is reported together.
  const errors: string[] = [];
  const attempt = <T>(f: () => T): T | undefined => {
    try {
      return f();
    } catch (e) {
      if (!(e instanceof Refusal)) throw e;
      errors.push(e.message);
    }
  };
  const facts: Record<string, unknown> = {};
  for (const key of PLAIN) {
    const v = cell(row, key);
    if (v !== undefined) facts[key] = attempt(() => parse(factsBody.shape[key], v));
  }
  const rate = attempt(() => { const v = cell(row, "rate_per_sqft"); return v === undefined ? undefined : parse(rateField, v); });
  if (rate === null) errors.push("A rate cannot be cleared from a spreadsheet. Unpublish the project instead.");
  const checked = attempt(() => { const v = cell(row, "last_checked"); return v === undefined ? undefined : parse(checkedField, v); });
  if (checked === null) errors.push("The last checked date cannot be cleared from a spreadsheet.");
  if (checked && checked > today()) errors.push("The last checked date cannot be in the future.");
  const list = attempt(() => { const v = cell(row, "flats"); return v === undefined ? undefined : parse(configsBody, v === null ? [] : flats(v)); });
  const numbers = [...new Set((cell(row, "maharera_no") ?? "").split(/[;,]/).filter((n) => n.trim())
    .map((n) => attempt(() => parse(reraField, n))).filter((n) => typeof n === "string"))];
  if (errors.length) throw new Refusal(errors[0], 400, errors);

  // Which project it is.
  const slug = cell(row, "slug")?.toLowerCase();
  const owners = numbers.length
    ? await run<{ id: number; slug: string; rera_no: string }>("select p.id, p.slug, h.rera_no from phases h join projects p on p.id = h.project_id where h.rera_no = any($1::text[])", [numbers])
    : [];
  let id: number | undefined;
  if (slug) {
    const [found] = await run<{ id: number }>("select id from projects where slug = $1", [slug]);
    if (!found) throw new Refusal(`No project has the address "${slug}". Leave it empty to add a new project.`);
    id = found.id;
  } else id = owners[0]?.id;
  const other = owners.find((o) => o.id !== id);
  if (other) throw new Refusal(`${other.rera_no} belongs to ${other.slug}, which is a different project.`);

  const create = id === undefined;
  if (id === undefined) {
    if (!numbers.length) throw new Refusal("Give the slug of a project, or a MahaRERA number.");
    id = await insertProject(run, {
      name: parse(required("The name", 120), facts.name), developer: parse(required("The developer", 120), facts.developer),
      node: cell(row, "area"), held_reason: "Added from a spreadsheet. Choose a tier when its details are complete.",
    });
  }

  const done = await changeWithin(run, staff, { id }, create ? "project_add" : "project_edit", async (t, p) => {
    await setFacts(t, p.id, facts as Facts);
    const area = cell(row, "area");
    if (!create && area !== undefined) await setNode(t, p, area);
    for (const n of numbers) if (!p.phases.some((h) => h.rera_no === n)) await addPhase(t, p.id, { rera_no: n });
    if (list) {
      // A flat keeps its row when its size is the same, so a repeat of the same sheet changes nothing.
      await setConfigs(t, p, list.map((c) => ({
        ...c, rent: c.rent ?? p.configs.find((x) => x.bhk === c.bhk && x.carpet === c.carpet)?.rent ?? null,
        id: p.configs.find((x) => x.bhk === c.bhk && x.carpet === c.carpet)?.id,
      })));
    }
    if (rate && rate !== p.staff?.rate_per_sqft) {
      const source = (facts.price_source as string | null | undefined) === undefined ? p.staff?.price_source : (facts.price_source as string | null);
      if (!source) throw new Refusal("A new rate needs a price source.");
      const current = await addPrice(t, p, { rate, onDate: checked ?? today(), source, note: "From a spreadsheet", checkedOn: checked ?? today() });
      if (!current) throw new Refusal("There is already a newer price for this project than the last checked date in this row.");
    } else if (checked) {
      if (!p.staff?.rate_per_sqft) throw new Refusal("The last checked date needs an asking rate.");
      if (p.staff.last_checked && checked < p.staff.last_checked) throw new Refusal(`The project was checked later than that, on ${p.staff.last_checked}.`);
      await t("update project_staff set last_checked = $2::date where project_id = $1", [p.id, checked]);
    }
  }, { from: "spreadsheet" });

  const changes = create ? [...["name", "developer", "node"].flatMap((field) => {
    const to = field === "node" ? done.touched.nodes[0] : facts[field];
    return to ? [{ field, from: null, to }] : [];
  }), ...done.changes.filter((c) => !["name", "developer", "node"].includes(c.field))] : done.changes;
  return {
    id, touched: done.touched,
    plan: { line: row.line, action: create ? "create" : changes.length ? "change" : "same", slug: done.slug, name: cell(row, "name") ?? null, changes, errors: [] },
  };
}

/** Works through the rows inside a transaction. A bad row is undone by itself, so the ones after it can still be checked. */
async function work(run: Query, staff: Pick<Staff, "email">, rows: SheetRow[]) {
  await lockCatalogue(run);
  const plan: PlanRow[] = [];
  const touched: Touched[] = [];
  const lines = new Map<number, number>();
  for (const row of rows) {
    await run("savepoint sheet_row");
    try {
      const done = await applyRow(run, staff, row);
      const earlier = lines.get(done.id);
      if (earlier) throw new Refusal(`This is the same project as row ${earlier}.`);
      lines.set(done.id, row.line);
      plan.push(done.plan);
      touched.push(done.touched);
    } catch (e) {
      if (!(e instanceof Refusal)) throw e;
      await run("rollback to savepoint sheet_row");
      plan.push({
        line: row.line, action: "error", slug: row.cells.slug || null, name: row.cells.name || null, changes: [],
        errors: e.reasons.length ? e.reasons : [e.message],
      });
    }
    await run("release savepoint sheet_row");
  }
  return { plan, touched };
}

const hash = (plan: PlanRow[]) => createHash("sha256").update(JSON.stringify(plan)).digest("hex");

/** Thrown to undo the preview's transaction. */
class Undo extends Error {
  readonly plan: PlanRow[];

  constructor(plan: PlanRow[]) {
    super("preview");
    this.plan = plan;
  }
}

export async function previewSheet(staff: Pick<Staff, "email">, fileName: string, bytes: Buffer): Promise<Preview> {
  const rows = await readSheetFile(fileName, bytes, COLUMNS.map((c) => c.key), MAX_ROWS);
  let plan: PlanRow[] = [];
  try {
    await tx(async (run) => {
      throw new Undo((await work(run, staff, rows)).plan);
    });
  } catch (e) {
    if (!(e instanceof Undo)) throw e;
    plan = e.plan;
  }
  const id = randomUUID();
  const file = fileName.slice(0, 200);
  await q("delete from sheet_uploads where applied_at is null and created_at < now() - interval '1 day'");
  await q("insert into sheet_uploads (id, who, file_name, rows, plan_hash) values ($1, $2, $3, $4, $5)", [id, staff.email, file, JSON.stringify(rows), hash(plan)]);
  return { id, file, rows: plan, errors: plan.filter((r) => r.action === "error").length };
}

/** Applies a previewed sheet: every row or none. */
export async function applySheet(staff: Pick<Staff, "email">, id: string): Promise<{ created: number; changed: number }> {
  const { touched, ...counts } = await tx(async (run) => {
    const [sheet] = await run<{ file_name: string; rows: SheetRow[]; plan_hash: string; applied_at: Date | null }>(
      "select file_name, rows, plan_hash, applied_at from sheet_uploads where id = $1 and who = $2 for update", [id, staff.email]);
    if (!sheet) throw new Refusal("That preview has expired. Upload the spreadsheet again.", 404);
    if (sheet.applied_at) throw new Refusal("That spreadsheet has already been applied.", 409);
    const { plan, touched } = await work(run, staff, sheet.rows);
    if (hash(plan) !== sheet.plan_hash)
      throw new Refusal("The catalogue has changed since the preview, so this would now do something else. Upload the spreadsheet again.", 409);
    const bad = plan.filter((r) => r.action === "error").length;
    if (bad) throw new Refusal(`${bad} ${bad === 1 ? "row has" : "rows have"} errors. Correct the spreadsheet and upload it again. Nothing was saved.`, 409);
    const counts = { created: plan.filter((r) => r.action === "create").length, changed: plan.filter((r) => r.action === "change").length };
    await run("update sheet_uploads set applied_at = now() where id = $1", [id]);
    await audit(staff, "sheet_apply", `sheet:${id}`, { file: sheet.file_name, rows: plan.length, ...counts }, run);
    return { ...counts, touched: touched.filter((_, i) => plan[i].action !== "same") };
  });
  await refresh(touched);
  return counts;
}
