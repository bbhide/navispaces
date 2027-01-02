import { audit } from "../audit";
import { invalidateCatalogue, logChanges, type Change, type RegisterFields, type StaffFields } from "../catalog";
import { q, tx, type Query } from "../db";
import { indexNow } from "../indexnow";
import type { Phase } from "../types";
import { loadAreas } from "./areas";
import { assess, batches, lockCatalogue, todayUtc } from "./assess";
import { readExtract, Refused, type Extract, type PhaseFacts } from "./extract";
import { bestPoint, inScope, listedStatus, middleRate, RULES } from "./rules";

/*
 * Imports one extract folder. Safe to run again: rows are matched by registration number, compared with what is
 * stored, and written only where they differ. Each batch is one transaction, so a run that stops half way is
 * finished by running it again. Nothing here writes a table that staff own; see db/migrations/0010_catalogue.sql.
 */

export interface Counts {
  registrations: number;
  created: number;
  changed: number;
  unchanged: number;
  bad: number;
  projects_created: number;
  prices_changed: number;
}
export interface RunResult extends Partial<Counts> {
  id: number;
  status: "done" | "refused" | "failed";
  refused_reason: string | null;
  notes: string[];
}
interface Options {
  dir: string;
  dryRun?: boolean;
  startedBy: string;
  today?: string;
  /** Someone has looked and the fall in registrations is real. Kept with the run and in the audit list. */
  acceptFall?: boolean;
  /** How many registrations they were shown when they accepted. A different number now has not been looked at. */
  fallSeen?: number;
  /** Also create projects that are out of scope (inScope in rules.ts). They come in held. */
  everything?: boolean;
}

/** Claims the one place for a running import. Null when another holds it. */
export async function startRun(o: Pick<Options, "dryRun" | "startedBy">): Promise<number | null> {
  // A run whose process died never finished its row. No real run takes an hour.
  await q(
    `update import_runs set status = 'failed', refused_reason = 'It stopped without finishing. Run it again.', finished_at = now()
     where status = 'running' and started_at < now() - interval '1 hour'`,
  );
  const [row] = await q<{ id: number }>(
    "insert into import_runs (started_by, dry_run) values ($1, $2) on conflict do nothing returning id",
    [o.startedBy, o.dryRun ?? false],
  );
  return row?.id ?? null;
}

/** Everything from start to finish. For the script and tests; admin calls startRun and finishRun apart. */
export async function runImport(o: Options): Promise<RunResult> {
  const id = await startRun(o);
  if (id === null) throw new Error("Another import is running.");
  return finishRun(id, o);
}

class DryRunDone extends Error {}

/** Never throws for a bad extract or a failed write: the run's row and the result say what happened. */
export async function finishRun(id: number, o: Options): Promise<RunResult> {
  const notes: string[] = [];
  let extract: Extract | undefined;
  const counts: Counts = { registrations: 0, created: 0, changed: 0, unchanged: 0, bad: 0, projects_created: 0, prices_changed: 0 };
  const touched = new Set<number>();
  let status: RunResult["status"] = "done";
  let reason: string | null = null;
  try {
    extract = await readExtract(o.dir);
    counts.registrations = extract.phases.length;
    counts.bad = extract.bad.length;
    const fall = await fallSince(extract.phases.length);
    const refusal = fall && `${fall} A fall of more than ${RULES.maxFall * 100}% looks like a broken extract. If it is real, an admin can accept it under Imports, or run the script with --accept-fall.`;
    if (o.fallSeen !== undefined && o.fallSeen !== extract.phases.length)
      throw new Refused(`The extract is not the one that was accepted, which had ${o.fallSeen} registrations. ${refusal ?? `It now has ${extract.phases.length}, which is not a fall. Run the import again.`}`);
    if (refusal && !o.acceptFall) throw new Refused(refusal);
    if (fall) {
      notes.push(`${fall} The fall was accepted by ${o.startedBy}.`);
      await q("update import_runs set fall_accepted_by = $2 where id = $1", [id, o.startedBy]);
      if (!o.dryRun) await audit({ email: o.startedBy }, "import_accept_fall", `import:${id}`, { fall });
    }
    if (o.dryRun) {
      // The same work in one transaction that is then thrown away, so the counts are the real ones.
      await tx(async (t) => {
        await importAll((fn) => fn(t), extract!, o, counts, notes, touched);
        throw new DryRunDone();
      }).catch((e) => {
        if (!(e instanceof DryRunDone)) throw e;
      });
    } else {
      await importAll(tx, extract, o, counts, notes, touched);
    }
  } catch (e) {
    status = e instanceof Refused ? "refused" : "failed";
    reason = e instanceof Refused ? e.message : "Something went wrong while writing. The server log has the details. It is safe to run again.";
    if (status === "failed") console.error("Import failed", e);
  }
  await q(
    `update import_runs set finished_at = now(), status = $2, refused_reason = $3, extract_at = $4, registrations = $5, created = $6,
       changed = $7, unchanged = $8, bad = $9, projects_created = $10, prices_changed = $11, bad_rows = $12, notes = $13 where id = $1`,
    [
      id, status, reason, extract?.generatedAt ?? null, extract ? counts.registrations : null, counts.created, counts.changed, counts.unchanged,
      counts.bad, counts.projects_created, counts.prices_changed, JSON.stringify(extract?.bad.slice(0, 100) ?? []), JSON.stringify(notes),
    ],
  );
  // Also after a failure: the batches before it were kept.
  if (!o.dryRun && status !== "refused") {
    invalidateCatalogue();
    await announce([...touched]);
  }
  return { id, status, refused_reason: reason, notes, ...counts };
}

/** What to say when the extract holds far fewer registrations than the last good run, or null. */
async function fallSince(now: number): Promise<string | null> {
  const [last] = await q<{ registrations: number }>(
    "select registrations from import_runs where status = 'done' and not dry_run order by id desc limit 1",
  );
  if (!now) throw new Refused("The extract has no registrations.");
  return last && now < last.registrations * (1 - RULES.maxFall) ? `The extract has ${now} registrations; the last run had ${last.registrations}.` : null;
}

/** Tells search engines about public pages that changed. */
async function announce(ids: number[]) {
  if (!ids.length) return;
  const rows = await q<{ slug: string }>("select slug from projects where id = any($1::int[]) and published and tier <> 'held'", [ids]);
  if (!rows.length) return;
  await indexNow(rows.map((r) => `/projects/${r.slug}`));
}

// The stored side. Column names are the tables' own, so a row can be compared and written as it is.

interface PhaseRow {
  name: string | null;
  promoter: string | null;
  qr_url: string | null;
  registered_on: string | null;
  possession: string | null;
  possession_history: Phase["possessionHistory"];
  towers: number | null;
  floors: number | null;
  units: number | null;
  sold: number | null;
  progress_pct: number | null;
  read_on: string | null;
}
interface MixRow { bhk: number; carpet: number; carpet_max: number | null; units: number | null; sold: number | null }
interface PriceRow { quarter: string; rate: number; sales: number }
interface StoredPhase { id: number; rera_no: string; project_id: number; facts: PhaseFacts | null; r: PhaseRow | null; mix: MixRow[] }

const PHASE_COLUMNS = `name text, promoter text, qr_url text, registered_on date, possession date, possession_history jsonb, towers int, floors int,
  units int, sold int, progress_pct float8, read_on date`;
const PROJECT_COLUMNS = `name text, developer text, status text, possession date, towers int, floors int, units int, lat float8, lon float8,
  price_source text, record_url text, read_on date`;
const names = (columns: string) => columns.split(",").map((c) => c.trim().split(" ")[0]);

/** Whether two rows hold the same values, whatever order the keys are in. Reading the register again is not a change. */
function same(a: object | null, b: object, ignore: string[] = []): boolean {
  const flat = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(flat)
      : v && typeof v === "object" ? Object.entries(v).filter(([k, x]) => x !== undefined && !ignore.includes(k)).sort(([x], [y]) => (x < y ? -1 : 1)).map(([k, x]) => [k, flat(x)])
        : v;
  return a !== null && JSON.stringify(flat(a)) === JSON.stringify(flat(b));
}

const day = (iso: string | null) => iso?.slice(0, 10) ?? null;
const month = (date: string | null) => date?.slice(0, 7) ?? null;

function groupBy<T extends { registration_no: string }>(rows: T[]): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const r of rows) out.set(r.registration_no, [...(out.get(r.registration_no) ?? []), r]);
  return out;
}

/** The total when every phase gives one. A total with a phase missing would be a wrong number, not a partial one. */
function total(values: (number | null)[]): number | null {
  return values.length && values.every((v) => v !== null) ? values.reduce<number>((a, b) => a + b!, 0) : null;
}

/** What every phase that says anything agrees on. */
function agreed(values: (string | null)[]): string | null {
  const said = new Set(values.filter((v) => v !== null));
  return said.size === 1 ? [...said][0] : null;
}

/**
 * Every date filed, oldest first. The filings do not say when each was filed, except the first, which came with the
 * registration. A date this import sees move, with no revision filed for it, is added with the day it was read.
 */
function history(p: PhaseFacts, revisions: Extract["possession_revisions"], before: Phase["possessionHistory"]): Phase["possessionHistory"] {
  const now = p.current_completion_date;
  if (!revisions.length && before.length) {
    return !now || before.at(-1)!.date === now ? before : [...before, { date: now, recordedOn: day(p.read_at) }];
  }
  const sorted = [...revisions].sort((a, b) => a.seq - b.seq);
  const dates = [sorted[0]?.original_date ?? p.original_completion_date, ...sorted.map((r) => r.revised_date), now].filter((d) => d !== null);
  return dates.filter((d, i) => d !== dates[i - 1]).map((date, i) => ({ date, recordedOn: i === 0 && dates.length > 1 ? p.registration_date : null }));
}

function phaseRow(p: PhaseFacts, progress: number | null, revisions: Extract["possession_revisions"], old: PhaseRow | null): PhaseRow {
  return {
    name: p.phase_name,
    promoter: p.promoter_name,
    // Buyers scan this expecting the government's own record.
    qr_url: p.maharera_url && new URL(p.maharera_url).hostname.endsWith(".gov.in") ? p.maharera_url : null,
    registered_on: p.registration_date,
    possession: p.current_completion_date,
    possession_history: history(p, revisions, old?.possession_history ?? []),
    towers: p.tower_count,
    floors: p.max_floors_sanctioned ?? p.max_floors_proposed,
    units: p.total_units,
    sold: p.sold_units,
    progress_pct: progress,
    read_on: day(p.read_at),
  };
}

/** "2 BHK" is 2, a studio or 1 RK is 0. Other wording, and halves the table cannot hold, are left out. */
function bhkOf(type: string | null): number | null {
  if (/studio|\brk\b/i.test(type ?? "")) return 0;
  const m = /(\d+(?:\.\d+)?)\s*-?\s*bhk/i.exec(type ?? "");
  return m && Number.isInteger(Number(m[1])) ? Number(m[1]) : null;
}

function mixRows(rows: Extract["unit_mix"]): MixRow[] {
  const out = new Map<string, MixRow>();
  const add = (a: number | null, b: number | null) => (a === null || b === null ? null : a + b);
  for (const r of rows) {
    const bhk = bhkOf(r.unit_type);
    if (bhk === null || r.carpet_min_sqft === null) continue;
    const key = `${bhk} ${r.carpet_min_sqft}`;
    const old = out.get(key);
    out.set(key, {
      bhk, carpet: r.carpet_min_sqft,
      carpet_max: Math.max(old?.carpet_max ?? 0, r.carpet_max_sqft ?? r.carpet_min_sqft),
      units: old ? add(old.units, r.total_units) : r.total_units,
      sold: old ? add(old.sold, r.sold_units) : r.sold_units,
    });
  }
  return [...out.values()].sort((a, b) => a.bhk - b.bhk || a.carpet - b.carpet);
}

const PRICE_SOURCE = "Registered agreements, through RERA Inspector";

function projectRow(phases: PhaseFacts[], hasPrices: boolean, today: string): RegisterFields {
  const dates = phases.map((p) => p.current_completion_date);
  const reads = phases.map((p) => day(p.read_at));
  const floors = phases.map((p) => p.max_floors_sanctioned ?? p.max_floors_proposed);
  const point = bestPoint(phases);
  return {
    name: phases[0].project_name,
    // Only the brand. The company that filed is on the phase; buyers do not know it by that name.
    developer: agreed(phases.map((p) => p.brand_name)),
    status: listedStatus(phases, today),
    // The day the last phase is due, of those that give one.
    possession: dates.reduce((a, b) => (a === null || (b !== null && b > a) ? b : a), null),
    towers: total(phases.map((p) => p.tower_count)),
    floors: floors.every((f) => f !== null) ? Math.max(...(floors as number[])) : null,
    units: total(phases.map((p) => p.total_units)),
    lat: point?.lat ?? null,
    lon: point?.lon ?? null,
    price_source: hasPrices ? PRICE_SOURCE : null,
    record_url: phases[0].rera_inspector_url,
    // The page is only as fresh as the phase read longest ago.
    read_on: reads.every((d) => d !== null) ? reads.reduce((a, b) => (a! < b! ? a : b)) : null,
  };
}

const slugOf = (text: string, longest: number) =>
  text.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, longest).replace(/-$/, "");

/**
 * An address for a new project that no project has or had. Two can share a name, or differ only near the end of a long
 * one, so the later one adds its whole registration number, and a count if even that is taken. `taken` gets the answer.
 */
export function freeSlug(name: string, registrationNo: string, taken: Set<string>): string {
  const plain = slugOf(name, 70);
  const numbered = [slugOf(name, 55), registrationNo.toLowerCase()].filter(Boolean).join("-");
  let slug = plain && !taken.has(plain) ? plain : numbered;
  for (let n = 2; taken.has(slug); n++) slug = `${numbered}-${n}`;
  taken.add(slug);
  return slug;
}

/** One project's worth of the extract, matched to what is stored. */
interface Plan { id: number | null; slug: string | null; fromExtract: PhaseFacts[]; stored: StoredPhase[] }

async function importAll(
  inTx: <T>(fn: (q: Query) => Promise<T>) => Promise<T>,
  x: Extract, o: Options, counts: Counts, notes: string[], touched: Set<number>,
) {
  const today = o.today ?? todayUtc();
  const source = "import";
  // The lock first, as lockCatalogue says: in a dry run this transaction goes on to need it, holding every area's row.
  await inTx(async (t) => {
    await lockCatalogue(t);
    await loadAreas(t);
  });

  const { stored, samples, taken, registers, staff, prices } = await inTx(async (t) => ({
    stored: await t<StoredPhase>(
      `select h.id, upper(trim(h.rera_no)) as rera_no, h.project_id, f.facts, to_jsonb(r) - 'phase_id' as r,
         (select coalesce(jsonb_agg(to_jsonb(m) - 'id' - 'phase_id' order by m.bhk, m.carpet), '[]') from register_configurations m where m.phase_id = h.id) as mix
       from phases h join projects p on p.id = h.project_id
       left join register_filings f on f.phase_id = h.id left join phase_register r on r.phase_id = h.id
       where h.rera_no is not null and not p.sample order by h.sort, h.id`,
    ),
    samples: new Set((await t<{ n: string }>("select upper(trim(h.rera_no)) as n from phases h join projects p on p.id = h.project_id where p.sample")).map((r) => r.n)),
    taken: new Set((await t<{ slug: string }>("select slug from projects union select slug from slug_aliases")).map((r) => r.slug)),
    registers: new Map((await t<{ id: number; r: RegisterFields }>("select project_id as id, to_jsonb(r) - 'project_id' as r from project_register r")).map((r) => [r.id, r.r])),
    staff: new Map((await t<{ id: number; s: StaffFields }>("select project_id as id, to_jsonb(s) as s from project_staff s")).map((r) => [r.id, r.s])),
    prices: new Map((await t<{ id: number; rows: PriceRow[] }>(
      "select project_id as id, jsonb_agg(to_jsonb(g) - 'project_id' order by quarter) as rows from registered_prices g group by project_id",
    )).map((r) => [r.id, r.rows])),
  }));

  // Match on the registration number first: RERA Inspector's grouping can change, and a page's address must not.
  const byNumber = new Map(stored.map((s) => [s.rera_no, s]));
  const byProject = new Map<number, StoredPhase[]>();
  for (const s of stored) byProject.set(s.project_id, [...(byProject.get(s.project_id) ?? []), s]);
  const groups = new Map<string, PhaseFacts[]>();
  let clash = 0;
  for (const p of x.phases) {
    if (samples.has(p.registration_no)) clash++;
    else groups.set(p.project_key, [...(groups.get(p.project_key) ?? []), p]);
  }
  if (clash) notes.push(`${clash} registrations skipped: an invented sample project uses the same number.`);

  const plans = new Map<number, Plan>();
  const fresh: Plan[] = [];
  let regrouped = 0, left = 0;
  for (const phases of groups.values()) {
    const wanted = o.everything || inScope(phases, today);
    phases.sort((a, b) => (a.registration_no < b.registration_no ? -1 : 1));
    const homes = new Set(phases.flatMap((p) => byNumber.get(p.registration_no)?.project_id ?? []));
    if (homes.size > 1) regrouped++;
    const planFor = (id: number) => {
      if (!plans.has(id)) plans.set(id, { id, slug: null, fromExtract: [], stored: byProject.get(id)! });
      return plans.get(id)!;
    };
    let created: Plan | undefined;
    for (const p of phases) {
      const home = byNumber.get(p.registration_no)?.project_id ?? [...homes][0];
      if (home !== undefined) planFor(home).fromExtract.push(p);
      else if (!wanted) left++;
      else if (created) created.fromExtract.push(p);
      else {
        fresh.push((created = { id: null, slug: freeSlug(p.project_name, p.registration_no, taken), fromExtract: [p], stored: [] }));
      }
    }
  }
  if (left) notes.push(`${left} registrations left out: not homes under construction with a registration in force and ${RULES.minUnits} flats or more.`);
  if (regrouped) notes.push(`${regrouped} groups in the extract cover more than one of our projects. Those projects were kept apart.`);
  const inExtract = new Set(x.phases.map((p) => p.registration_no));
  const gone = stored.filter((s) => s.facts && !inExtract.has(s.rera_no)).length;
  if (gone) notes.push(`${gone} registrations we hold are not in this extract. They were left as they were.`);

  const progress = new Map(x.progress.map((p) => [p.registration_no, p.avg_pct]));
  const revisions = groupBy(x.possession_revisions);
  const mixes = groupBy(x.unit_mix);
  const paid = groupBy(x.prices);
  const badPrices = x.bad.some((b) => b.file === "prices.ndjson");
  const badProgress = x.bad.some((b) => b.file === "progress.ndjson");
  const badMix = x.bad.some((b) => b.file === "unit_mix.ndjson");
  const created = new Set<number>();

  // A failed batch must not be counted, so each adds its counts once its transaction is in.
  for (const batch of batches([...plans.values(), ...fresh], 200)) {
    const done = await inTx(async (t) => writeBatch(t, batch));
    for (const id of done.ids) touched.add(id);
    for (const id of done.created) created.add(id);
    counts.created += done.phasesCreated;
    counts.changed += done.phasesChanged;
    counts.unchanged += done.phasesUnchanged;
    counts.projects_created += done.created.length;
    counts.prices_changed += done.pricesChanged;
  }
  for (const id of await inTx((t) => assess(t, source, today, created))) touched.add(id);

  async function writeBatch(t: Query, batch: Plan[]) {
    const out = { ids: [] as number[], created: [] as number[], phasesCreated: 0, phasesChanged: 0, phasesUnchanged: 0, pricesChanged: 0 };
    await lockCatalogue(t);
    await t("select set_config('navispaces.writer', 'import', true)");
    const insert = async (sql: string, rows: object[]) => (rows.length ? t(sql, [JSON.stringify(rows)]) : []);

    const newProjects = batch.filter((p) => p.id === null);
    const ids = new Map((await insert(
      "insert into projects (slug) select x.slug from jsonb_to_recordset($1::jsonb) as x(slug text) returning id, slug", newProjects.map((p) => ({ slug: p.slug })),
    ) as { id: number; slug: string }[]).map((r) => [r.slug, r.id]));
    const idOf = (p: Plan) => p.id ?? ids.get(p.slug!)!;
    out.created = [...ids.values()];

    const newPhases = batch.flatMap((plan) =>
      plan.fromExtract.filter((p) => !byNumber.has(p.registration_no)).map((p, i) => ({ project_id: idOf(plan), rera_no: p.registration_no, sort: plan.stored.length + i })));
    const phaseIds = new Map((await insert(
      `insert into phases (project_id, rera_no, sort) select x.project_id, x.rera_no, x.sort
       from jsonb_to_recordset($1::jsonb) as x(project_id int, rera_no text, sort int) returning id, rera_no`, newPhases,
    ) as { id: number; rera_no: string }[]).map((r) => [r.rera_no, r.id]));
    out.phasesCreated = newPhases.length;

    const filings: object[] = [], phaseRows: object[] = [], projectRows: object[] = [], mix: object[] = [], mixGone: object[] = [];
    const priceRows: object[] = [], priceGone: object[] = [];

    for (const plan of batch) {
      const id = idOf(plan);
      const several = plan.stored.length + newPhases.filter((n) => n.project_id === id).length > 1;
      const changes: Change[] = [];
      let moved = plan.id === null;

      for (const p of plan.fromExtract) {
        const old = byNumber.get(p.registration_no);
        const phase_id = old?.id ?? phaseIds.get(p.registration_no)!;
        // Missing from a file with bad rows, the figure may be one of those. The one we hold stays.
        const pct = progress.get(p.registration_no) ?? (badProgress ? old?.r?.progress_pct : null) ?? null;
        const row = phaseRow(p, pct, revisions.get(p.registration_no) ?? [], old?.r ?? null);
        const sameFacts = same(old?.facts ?? null, p, ["read_at"]);
        const sameRow = same(old?.r ?? null, row, ["read_on"]);
        if (!sameFacts || old!.facts!.read_at !== p.read_at) filings.push({ phase_id, facts: p });
        if (!sameRow || old!.r!.read_on !== row.read_on) phaseRows.push({ phase_id, ...row });

        // Only the rows that differ. A flat type no longer filed goes, unless the file had bad rows and may just lack it.
        const nextMix = mixRows(mixes.get(p.registration_no) ?? []);
        const oldMix = old?.mix ?? [];
        const key = (m: MixRow) => `${m.bhk} ${m.carpet}`;
        const mixChanged = nextMix.filter((m) => !same(oldMix.find((x) => key(x) === key(m)) ?? null, m));
        const mixDropped = nextMix.length && !badMix ? oldMix.filter((m) => !nextMix.some((x) => key(x) === key(m))) : [];
        mix.push(...mixChanged.map((m) => ({ phase_id, ...m })));
        mixGone.push(...mixDropped.map((m) => ({ phase_id, bhk: m.bhk, carpet: m.carpet })));

        if (!old) continue;
        const sameMix = !mixChanged.length && !mixDropped.length;
        if (sameFacts && sameRow && sameMix) {
          out.phasesUnchanged++;
          continue;
        }
        out.phasesChanged++;
        moved = true;
        // Alerts go out on the exact field "possession", which is the project's. A phase's own carries its number.
        const field = (f: string) => (several ? `${f}:${p.registration_no}` : f);
        if (several) changes.push({ field: field("possession"), old: month(old.r?.possession ?? null), new: month(row.possession) });
        changes.push(
          { field: field("promoter"), old: old.r?.promoter ?? null, new: row.promoter },
          { field: field("sold"), old: old.r?.sold ?? null, new: row.sold },
          { field: field("progressPct"), old: old.r?.progress_pct ?? null, new: row.progress_pct },
          { field: field("registrationStatus"), old: old.facts?.status ?? null, new: p.status },
          { field: field("lapsed"), old: String(old.facts?.is_lapsed ?? "unknown"), new: String(p.is_lapsed ?? "unknown") },
        );
        if (!sameMix) {
          const say = (rows: MixRow[]) => rows.map((m) => `${m.bhk} BHK ${m.carpet} sq ft: ${m.units ?? "?"}`).join("; ") || null;
          changes.push({ field: field("unitMix"), old: say(oldMix), new: say(nextMix) });
        }
      }
      const added = plan.id === null ? 0 : plan.fromExtract.filter((p) => !byNumber.has(p.registration_no)).length;
      if (added) {
        changes.push({ field: "phases", old: plan.stored.length, new: plan.stored.length + added });
        moved = true;
      }

      // Prices: one figure a quarter for the project. Several phases give the middle rate of the agreements behind them.
      const quarters = new Map<string, { rate: number; sales: number }[]>();
      for (const p of plan.fromExtract) {
        for (const r of paid.get(p.registration_no) ?? []) {
          quarters.set(r.quarter, [...(quarters.get(r.quarter) ?? []), { rate: r.median_rate_psf, sales: r.sales_count }]);
        }
      }
      const nextPrices: PriceRow[] = [...quarters].map(([quarter, rows]) => ({ quarter, ...middleRate(rows) }));
      const oldPrices = prices.get(id) ?? [];
      const whole = plan.stored.every((s) => inExtract.has(s.rera_no)) && !badPrices;
      const dropped = nextPrices.length && whole ? oldPrices.filter((r) => !quarters.has(r.quarter)) : [];
      const say = (r: PriceRow | undefined) => (r ? `${r.rate} (${r.sales} sales)` : null);
      for (const r of nextPrices) {
        const old = oldPrices.find((x) => x.quarter === r.quarter);
        if (same(old ?? null, r)) continue;
        priceRows.push({ project_id: id, ...r });
        changes.push({ field: `registeredPrice:${r.quarter}`, old: say(old), new: say(r) });
      }
      for (const r of dropped) {
        priceGone.push({ project_id: id, quarter: r.quarter });
        changes.push({ field: `registeredPrice:${r.quarter}`, old: say(r), new: null });
      }

      // The project's own row, from every phase it has, including any this extract left out.
      const inPlan = new Map(plan.fromExtract.map((p) => [p.registration_no, p]));
      const all = [
        ...plan.stored.flatMap((s) => inPlan.get(s.rera_no) ?? s.facts ?? []),
        ...plan.fromExtract.filter((p) => !byNumber.has(p.registration_no)),
      ];
      const row = projectRow(all, nextPrices.length + oldPrices.length > 0, today);
      const old = registers.get(id) ?? null;
      if (!same(old, row)) projectRows.push({ project_id: id, ...row });
      if (!same(old, row, ["read_on"])) {
        moved = true;
        const mine = staff.get(id);
        for (const f of ["name", "developer", "status", "possession", "towers", "floors", "units"] as const) {
          // Where staff have entered their own value the page did not change, so nobody should be alerted.
          const shown = (mine?.[f] ?? null) === null;
          const value = (r: RegisterFields | null) => (f === "possession" ? month(r?.possession ?? null) : (r?.[f] ?? null));
          changes.push({ field: shown ? f : `register:${f}`, old: value(old), new: value(row) });
        }
      }
      if (moved || changes.some((c) => c.field.startsWith("registeredPrice"))) out.ids.push(id);
      // A new project has no history to log.
      if (plan.id !== null) await logChanges(t, id, source, changes);
    }

    out.pricesChanged = priceRows.length + priceGone.length;
    const upsert = (table: string, key: string, columns: string, rows: object[]) => {
      const list = names(columns);
      return insert(
        `insert into ${table} (${key}, ${list.join(", ")})
         select x.${key}, ${list.map((c) => `x.${c}`).join(", ")} from jsonb_to_recordset($1::jsonb) as x(${key} int, ${columns})
         on conflict (${key}) do update set ${list.map((c) => `${c} = excluded.${c}`).join(", ")}`,
        rows,
      );
    };
    await upsert("register_filings", "phase_id", "facts jsonb", filings);
    await upsert("phase_register", "phase_id", PHASE_COLUMNS, phaseRows);
    await upsert("project_register", "project_id", PROJECT_COLUMNS, projectRows);
    await insert(
      `delete from register_configurations m using jsonb_to_recordset($1::jsonb) as x(phase_id int, bhk int, carpet float8)
       where m.phase_id = x.phase_id and m.bhk = x.bhk and m.carpet = x.carpet`, mixGone);
    await insert(
      `insert into register_configurations (phase_id, bhk, carpet, carpet_max, units, sold)
       select x.* from jsonb_to_recordset($1::jsonb) as x(phase_id int, bhk int, carpet float8, carpet_max float8, units int, sold int)
       on conflict (phase_id, bhk, carpet) do update set carpet_max = excluded.carpet_max, units = excluded.units, sold = excluded.sold`, mix);
    await insert(
      `delete from registered_prices g using jsonb_to_recordset($1::jsonb) as x(project_id int, quarter date)
       where g.project_id = x.project_id and g.quarter = x.quarter`, priceGone);
    await insert(
      `insert into registered_prices (project_id, quarter, rate, sales)
       select x.* from jsonb_to_recordset($1::jsonb) as x(project_id int, quarter date, rate int, sales int)
       on conflict (project_id, quarter) do update set rate = excluded.rate, sales = excluded.sales`, priceRows);
    return out;
  }
}
