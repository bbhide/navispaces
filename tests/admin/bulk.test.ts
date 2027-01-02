import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { GET as matching, POST as bulk } from "@/app/api/admin/projects/bulk/route";
import { today } from "@/lib/admin/fields";
import { catalogueCounts } from "@/lib/admin/dashboard";
import { projectFilter } from "@/lib/admin/project-filter";
import { projectHistory } from "@/lib/admin/projects";
import { activity } from "@/lib/admin/staff";
import { hrefWith } from "@/lib/admin/table";
import { adminProject, adminProjects, adminProjectsPage } from "@/lib/catalog";
import { q } from "@/lib/db";
import { call, freshDb } from "../helpers";
import { publicSlugs, sample, send, signIn } from "./helpers";

const A = "karnala-heights-panvel", B = "hillcrest-kharghar", C = "parkline-residences-kharghar";
beforeEach(async () => {
  await freshDb();
  await sample();
});
afterEach(() => vi.unstubAllEnvs());

const post = (body: unknown) => send(bulk, { body });
const list = async (query: Record<string, string>) => (await adminProjects(projectFilter((k) => query[k] ?? "").filter)).map((p) => p.slug);

test("strangers, the sales role and other sites are refused, and nothing changes", async () => {
  const body = { action: "unpublish", slugs: [A] };
  expect((await post(body)).status).toBe(401);
  expect((await send(matching, { method: "GET" })).status).toBe(401);
  await signIn("sales");
  expect((await post(body)).status).toBe(403);
  expect((await send(matching, { method: "GET" })).status).toBe(403);
  await signIn("data");
  expect((await call(bulk, { method: "POST", body, headers: { origin: "https://elsewhere.example" } })).status).toBe(403);
  expect(await publicSlugs()).toContain(A);
  expect(await q("select id from audit where action = 'project_unpublish'")).toEqual([]);
});

test("does what it can, and says what was refused and why", async () => {
  await signIn("data");
  expect((await post({ action: "unpublish", slugs: [A, B, B] })).json).toEqual({ done: [A, B], refused: [] });
  let shown = await publicSlugs();
  expect(shown).not.toContain(A);
  expect(shown).not.toContain(B);

  await q("update projects set position_checked = false where slug = $1", [B]);
  const r = await post({ action: "publish", slugs: [A, B, "nothing-here"] });
  expect(r.status).toBe(200);
  expect(r.json.done).toEqual([A]);
  expect(r.json.refused).toMatchObject([
    { slug: B, name: "Hillcrest", error: "This project cannot be published yet.", reasons: [expect.stringContaining("position on the map")] },
    { slug: "nothing-here", name: "nothing-here", reasons: [] },
  ]);
  shown = await publicSlugs();
  expect(shown).toContain(A);
  expect(shown).not.toContain(B);
  // Each is in the record by itself, as if it had been done on its own page.
  expect((await q<{ target: string; who: string }>("select target, who from audit where action in ('project_publish', 'project_unpublish') order by id")))
    .toEqual([A, B, A].map((s) => ({ target: `project:${s}`, who: "data@example.com" })));
});

test("sets the tier, the area and the day it was checked", async () => {
  await signIn("data");
  expect((await post({ action: "tier", tier: "held", slugs: [A, B] })).status).toBe(400);
  expect((await post({ action: "tier", tier: "held", reason: "Mandate ended", slugs: [A, B] })).json.done).toEqual([A, B]);
  expect(await adminProject(B)).toMatchObject({ tier: "held", heldReason: "Mandate ended", isPublic: false });
  expect((await post({ action: "tier", tier: "full", slugs: [A, B] })).json.done).toEqual([A, B]);

  await q("update projects set sample = false"); // a sample project never goes stale
  await q("update project_staff set last_checked = current_date - 40");
  expect((await adminProject(C))!.stale).toBe(true);
  expect((await post({ action: "checked", slugs: [C] })).json.done).toEqual([C]);
  expect(await adminProject(C)).toMatchObject({ lastChecked: today(), stale: false });

  expect((await post({ action: "area", node: "ulwe", slugs: [A] })).json).toEqual({ done: [A], refused: [] });
  expect((await adminProject(A))!.node).toBe("ulwe");
  expect((await post({ action: "area", node: "atlantis", slugs: [A] })).json.refused).toHaveLength(1);
});

test("takes 500 at most, and only what it knows", async () => {
  await signIn("data");
  const many = Array.from({ length: 501 }, (_, i) => `p-${i}`);
  expect((await post({ action: "checked", slugs: many })).status).toBe(400);
  expect((await post({ action: "checked", slugs: [] })).status).toBe(400);
  expect((await post({ action: "delete", slugs: [A] })).status).toBe(400);
});

test("exports the chosen projects, and records it", async () => {
  await signIn("data");
  await q("update project_staff set developer = '=1+1' where project_id = (select id from projects where slug = $1)", [A]);
  const r = await post({ action: "export", slugs: [B, A] });
  expect(r.headers.get("content-type")).toContain("text/csv");
  const lines = r.text.replace(/^\ufeff/, "").trim().split("\r\n");
  expect(lines).toHaveLength(3);
  expect(lines[1]).toContain("Hillcrest");
  expect(lines[2]).not.toMatch(/(^|,)"?=1/); // a cell a spreadsheet would run as a formula
  expect(await q("select detail from audit where action = 'project_export'")).toEqual([{ detail: { rows: 2 } }]);
});

test("the filters, and every match at once", async () => {
  await signIn("data");
  await q("update projects set sample = false"); // a sample project never goes stale
  await q("update project_staff set last_checked = current_date");
  const all = await list({});
  await q("update projects set published = false where slug = $1", [A]);
  await q("update projects set published = false, position_checked = false where slug = $1", [B]);
  await q("update project_staff set last_checked = current_date - 35 where project_id = (select id from projects where slug = $1)", [C]);
  expect(await list({ public: "ready" })).toEqual([A]);
  expect(await list({ public: "blocked" })).toEqual([B]);
  expect(await list({ reason: "position" })).toEqual([B]);
  expect(await list({ stale: "yes" })).toEqual([C]);
  expect((await list({ public: "yes" })).length).toBe(all.length - 2);
  const kharghar = await list({ area: "kharghar" });
  expect(kharghar).toContain(B);
  expect(kharghar).not.toContain(A);
  expect(await list({ area: "kharghar", search: "hillcrest" })).toEqual([B]);
  const p = (await adminProject(A))!;
  expect(await list({ developer: p.developer })).toContain(A);
  expect((await list({ pictures: "yes" })).length + (await list({ pictures: "no" })).length).toBe(all.length);
  // A word it does not know is no filter, rather than an error.
  expect((await list({ tier: "gold", sort: "price; drop table projects" })).length).toBe(all.length);

  const r = await send(matching, { method: "GET", url: "http://localhost:3000/api/admin/projects/bulk?area=kharghar" });
  expect(r.json.slugs.sort()).toEqual([...kharghar].sort());
});

test("orders and pages add up to the whole list", async () => {
  const { filter } = projectFilter((k) => (k === "sort" ? "-name" : ""));
  const first = await adminProjectsPage(filter, 1, 4);
  const names = [...first.rows];
  for (let n = 2; n <= Math.ceil(first.total / 4); n++) names.push(...(await adminProjectsPage(filter, n, 4)).rows);
  expect(names).toHaveLength(first.total);
  expect(new Set(names.map((p) => p.slug)).size).toBe(first.total);
  const low = names.map((p) => p.name.toLowerCase());
  expect(low).toEqual([...low].sort().reverse());
  // Past the end is the last page, as when the list got shorter.
  expect((await adminProjectsPage(filter, 99, 4)).page).toBe(Math.ceil(first.total / 4));
});

test("a changed filter starts again at page one", () => {
  const now = { search: "creek", page: "3", size: "25", sort: "" };
  expect(hrefWith("/x", now, { tier: "full" })).toBe("/x?search=creek&size=25&tier=full");
  expect(hrefWith("/x", now, { page: "4" })).toContain("page=4");
});

test("the dashboard counts every project once", async () => {
  await q("update projects set published = false where slug = $1", [A]);
  await q("update projects set position_checked = false where slug = $1", [B]);
  const c = await catalogueCounts();
  expect(c.yes + c.ready + c.blocked).toBe(c.total);
  expect(c).toMatchObject({ ready: 1, blocked: 1, reasons: [{ code: "position", n: 1 }] });
});

test("the history joins what staff did with what the import changed", async () => {
  await signIn("data");
  await post({ action: "unpublish", slugs: [A] });
  const id = (await adminProject(A))!.id;
  await q("insert into catalogue_changes (project_id, field, old, new, source, at) values ($1, 'units', '400', '410', 'import', now() + interval '1 minute'), ($1, 'towers', '2', '3', 'import', now() + interval '1 minute')", [id]);
  const h = await projectHistory(id, [A]);
  expect(h.map((r) => r.action)).toEqual(["import", "project_unpublish"]);
  expect(h[0].changes).toHaveLength(2);
});

test("activity by day, in Indian time, both days included", async () => {
  await q("insert into audit (who, action, at) values ('x', 'one', '2026-12-01T18:29:00Z'), ('x', 'two', '2026-12-01T18:31:00Z'), ('x', 'three', '2026-12-02T18:31:00Z')");
  const on = async (from?: string, to?: string) => (await activity({ who: "x", from, to })).rows.map((r) => r.action);
  expect(await on("2026-12-02", "2026-12-02")).toEqual(["two"]);
  expect(await on(undefined, "2026-12-01")).toEqual(["one"]);
  expect(await activity({ who: "x" }, 9, 2)).toMatchObject({ total: 3, page: 2, rows: [{ action: "one" }] });
});
