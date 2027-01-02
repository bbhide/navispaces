import { beforeEach, expect, test } from "vitest";
import { q } from "@/lib/db";
import type { PhaseFacts } from "@/lib/import/extract";
import { prune } from "@/lib/import/prune";
import { inScope, listedStatus } from "@/lib/import/rules";
import { runImport } from "@/lib/import/run";
import { freshDb } from "../helpers";
import { fixture, folder } from "./extract-folder";

const TODAY = "2026-12-23";
const phases = fixture().phases as unknown as PhaseFacts[];
const one = (no: string, more: Partial<PhaseFacts> = {}) => [{ ...phases.find((p) => p.registration_no === no)!, ...more }];
const numbers = async () => (await q<{ n: string }>("select rera_no as n from phases order by 1")).map((r) => r.n);
// Homes being built, registration in force, 20 flats or more. The rest of the fixture is lapsed, finished, plots,
// shops, too small, or too thinly filed to tell.
const IN_SCOPE = ["01", "02", "03", "04", "06", "07", "08", "11", "12", "13", "19"].map((n) => `P999000000${n}`);

beforeEach(freshDb);

test("in scope: homes still being built, in force, big enough", () => {
  expect(inScope(one("P99900000003"), TODAY)).toBe(true);
  expect(inScope(one("P99900000009"), TODAY)).toBe(false); // lapsed
  expect(inScope(one("P99900000010"), TODAY)).toBe(false); // finished
  expect(inScope(one("P99900000005"), TODAY)).toBe(false); // 12 flats
  expect(inScope(one("P99900000015"), TODAY)).toBe(false); // plots
  expect(inScope(one("P99900000016"), TODAY)).toBe(false); // shops
  expect(inScope(one("P99900000018"), TODAY)).toBe(false); // type not known
  expect(inScope(one("P99900000003", { current_completion_date: "2026-12-01" }), TODAY)).toBe(false); // overdue, so not known to be building
});

test("registered within a year makes an unfinished project a new launch", () => {
  expect(listedStatus(one("P99900000003"), TODAY)).toBe("under-construction");
  expect(listedStatus(one("P99900000003", { registration_date: "2026-01-10" }), TODAY)).toBe("new-launch");
  expect(listedStatus(one("P99900000003", { registration_date: "2025-12-23" }), TODAY)).toBe("under-construction");
  expect(listedStatus(one("P99900000010", { registration_date: "2026-06-01" }), TODAY)).toBe("ready");
});

test("an import brings in only what is in scope, and says how much it left", async () => {
  const r = await runImport({ dir: folder(fixture()), startedBy: "test", today: TODAY });
  expect(r.status).toBe("done");
  expect(await numbers()).toEqual(IN_SCOPE);
  expect(r.notes.join(" ")).toContain("8 registrations left out");
  // Again: nothing new, and what was left out is still left out.
  const again = await runImport({ dir: folder(fixture()), startedBy: "test", today: TODAY });
  expect([again.created, again.projects_created]).toEqual([0, 0]);
});

test("a project already held stays and is kept up to date when it falls out of scope", async () => {
  await runImport({ dir: folder(fixture()), startedBy: "test", today: TODAY });
  const files = fixture();
  files.phases.find((p) => p.registration_no === "P99900000003")!.is_lapsed = true;
  await runImport({ dir: folder(files), startedBy: "test", today: TODAY });
  expect(await q("select p.tier, p.held_reason from projects p join phases h on h.project_id = p.id where h.rera_no = 'P99900000003'"))
    .toEqual([{ tier: "held", held_reason: "The registration has lapsed" }]);
});

test("prune deletes what is out of scope and nobody touched, and only when told to", async () => {
  await runImport({ dir: folder(fixture()), startedBy: "test", today: TODAY, everything: true });
  const all = await numbers();
  expect(all).toHaveLength(19);
  const id = async (no: string) => (await q<{ id: number }>("select project_id as id from phases where rera_no = $1", [no]))[0].id;
  // Out of scope, but each has something a person did.
  await q("update projects set published = true where id = $1", [await id("P99900000009")]);
  await q("insert into project_staff (project_id, description) values ($1, 'Seen on site')", [await id("P99900000010")]);
  await q("insert into catalogue_changes (project_id, field, source) values ($1, 'name', 'staff:a@example.com')", [await id("P99900000015")]);
  // Made by staff: one of its registrations was never filed by the import.
  await q("insert into phases (project_id, rera_no) values ($1, 'P99900000099')", [await id("P99900000016")]);

  const dry = await prune({ write: false, by: "test", today: TODAY });
  expect(dry).toEqual({ projects: 15, inScope: 7, outOfScope: 7, kept: 3, deleted: 0 });
  expect(await numbers()).toEqual([...all, "P99900000099"].sort());

  const done = await prune({ write: true, by: "test", today: TODAY });
  expect(done.deleted).toBe(4);
  expect(await numbers()).toEqual([...IN_SCOPE, "P99900000009", "P99900000010", "P99900000015", "P99900000016", "P99900000099"].sort());
  expect(await q("select detail from audit where action = 'import_prune'")).toEqual([{ detail: { deleted: 4, kept: 3 } }]);
  expect((await prune({ write: true, by: "test", today: TODAY })).deleted).toBe(0);
});
