import { mkdirSync, mkdtempSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { PATCH as editMedia } from "@/app/api/admin/media/[id]/route";
import { POST as apply } from "@/app/api/admin/enrichment/route";
import { adminProject, getProject, invalidateCatalogue } from "@/lib/catalog";
import { q } from "@/lib/db";
import { applyEnrichment } from "@/lib/enrich/apply";
import { freshDb } from "../helpers";
import { png, projectId, sample, send, signIn } from "../admin/helpers";

let slug: string;
let id: number;
let reraNo: string;
let dir: string;
let data: string;
let media: string;

const run = (dryRun = false) => applyEnrichment({ dir, by: "data@example.com", dryRun });
const picture = (n: number, more: object = {}) =>
  ({ file: "one.png", kind: "photo", credit: "Sample Builders", source_url: `https://builder.example/${n}.png`, ...more });
const bundle = (more: object = {}) => ({
  registration_no: reraNo, batch: "first", developer: "Sample Builders", website: "https://builder.example/project",
  description: "Homes by the creek.", amenities: ["Garden", "Gym"], position: { lat: 19, lon: 73, source: "Builder's map" },
  images: [picture(1, { caption: "The front" })], sources: ["https://builder.example/project"], ...more,
});
const write = (content: unknown, name = `${reraNo}.json`) => writeFileSync(path.join(dir, name), JSON.stringify(content));
const count = async (sql: string) => (await q<{ n: number }>(`select count(*)::int as n from ${sql}`))[0].n;
const stored = () => { try { return readdirSync(media).length; } catch { return 0; } };

beforeEach(async () => {
  await freshDb();
  slug = await sample();
  id = await projectId(slug);
  reraNo = "P99900000001";
  await q("update phases set rera_no = $2 where id = (select min(id) from phases where project_id = $1)", [id, reraNo]);
  await q("update project_staff set developer = null, description = null, amenities = '[]', website = null where project_id = $1", [id]);
  await q("delete from media where project_id = $1", [id]);
  data = mkdtempSync(path.join(tmpdir(), "data-"));
  media = path.join(data, "media");
  dir = path.join(data, "enrichment");
  mkdirSync(dir);
  writeFileSync(path.join(dir, "one.png"), png());
  vi.stubEnv("DATA_DIR", data);
});
afterEach(() => vi.unstubAllEnvs());

test("fills the blanks, adds the picture and shows it with its credit", async () => {
  write(bundle());
  expect(await run()).toEqual({ bundles: 1, applied: 1, unchanged: 0, skipped: [], images: 1 });
  invalidateCatalogue();
  const p = (await getProject(slug))!;
  expect(p).toMatchObject({ developer: "Sample Builders", description: "Homes by the creek.", amenities: ["Garden", "Gym"], website: "https://builder.example/project" });
  expect(p.media).toMatchObject([{ alt: "The front", credit: "Sample Builders", source_url: "https://builder.example/1.png", permission: null, width: 4 }]);
  expect(await q("select who, action from audit where target = $1 and action = 'project_enrich'", [`project:${slug}`]))
    .toEqual([{ who: "data@example.com", action: "project_enrich" }]);
  expect(await count(`catalogue_changes where project_id = ${id} and field = 'description'`)).toBe(1);
  const [kept] = await q<{ sources: unknown[] }>("select sources from project_enrichment where project_id = $1", [id]);
  expect(kept.sources).toContainEqual({ position: { lat: 19, lon: 73, source: "Builder's map" } });
});

test("never replaces what staff entered", async () => {
  await q("update project_staff set developer = 'Staff Name', description = 'Staff words', amenities = '[\"Pool\"]', website = 'https://staff.example' where project_id = $1", [id]);
  write(bundle({ images: [] }));
  await run();
  expect((await adminProject(slug))!).toMatchObject({ developer: "Staff Name", description: "Staff words", amenities: ["Pool"], website: "https://staff.example" });
});

test("a second run changes nothing, even after staff delete a picture", async () => {
  write(bundle());
  await run();
  const before = [await count("audit"), await count("media"), stored()];
  expect(await run()).toEqual({ bundles: 1, applied: 0, unchanged: 1, skipped: [], images: 0 });
  expect([await count("audit"), await count("media"), stored()]).toEqual(before);
  await q("delete from media where project_id = $1", [id]);
  expect((await run()).unchanged).toBe(1);
  expect(await count("media where source_url is not null")).toBe(0);
});

test("a picture taken down stays hidden", async () => {
  await signIn("data");
  write(bundle());
  await run();
  const [m] = await q<{ id: number }>("select id from media where project_id = $1", [id]);
  expect((await send(editMedia, { method: "PATCH", params: { id: String(m.id) }, body: { alt: "The front", withdraw: true } })).status).toBe(200);
  await run();
  invalidateCatalogue();
  expect((await getProject(slug))!.media).toEqual([]);
});

test("a dry run writes nothing", async () => {
  write(bundle());
  const before = [await count("audit"), await count("media"), await count("project_enrichment"), await count("catalogue_changes")];
  expect(await run(true)).toEqual({ bundles: 1, applied: 1, unchanged: 0, skipped: [], images: 1 });
  expect([await count("audit"), await count("media"), await count("project_enrichment"), await count("catalogue_changes")]).toEqual(before);
  expect(stored()).toBe(0);
  expect((await adminProject(slug))!.description).toBeNull();
});

test("skips what it cannot use, saying why, and carries on", async () => {
  write(bundle());
  write(bundle({ registration_no: "P99900000999" }), "a.json");
  write(bundle({ extra: 1 }), "b.json");
  write(bundle({ website: "http://builder.example" }), "c.json");
  writeFileSync(path.join(dir, "d.json"), "not json");
  write([], "worklist.json");
  const out = await run();
  expect([out.bundles, out.applied]).toEqual([5, 1]);
  expect(out.skipped.map((s) => s.file)).toEqual(["a.json", "b.json", "c.json", "d.json"]);
  expect(out.skipped[0].why).toContain("No project has the registration P99900000999");
});

test("a picture from outside the folder is refused, and nothing of that bundle is kept", async () => {
  writeFileSync(path.join(data, "outside.png"), png());
  symlinkSync(path.join(data, "outside.png"), path.join(dir, "link.png"));
  for (const file of ["../outside.png", path.join(data, "outside.png"), "link.png"]) {
    write(bundle({ images: [picture(1, { file })] }));
    const out = await run();
    expect([file, out.applied, out.skipped.length]).toEqual([file, 0, 1]);
    expect(out.skipped[0].why).toContain("inside the folder");
  }
  expect([await count("media where source_url is not null"), await count("project_enrichment"), stored()]).toEqual([0, 0, 0]);
});

test("the route applies the server's folder and records it, and says when there is none", async () => {
  await signIn("data");
  write(bundle());
  const done = await send(apply, { body: { dryRun: false } });
  expect([done.status, done.json.applied, done.json.images]).toEqual([200, 1, 1]);
  expect(await count("audit where action = 'enrichment_run'")).toBe(1);
  vi.stubEnv("DATA_DIR", path.join(data, "missing"));
  const none = await send(apply, { body: { dryRun: true } });
  expect([none.status, none.json.error]).toEqual([503, expect.stringContaining("no enrichment folder")]);
  await signIn("sales");
  expect((await send(apply, { body: { dryRun: true } })).status).toBe(403);
});
