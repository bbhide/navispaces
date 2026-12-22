import { beforeEach, describe, expect, test } from "vitest";
import { POST as remove } from "@/app/api/me/delete/route";
import { DELETE, GET, POST } from "@/app/api/saved/route";
import { allProjects, invalidateCatalogue } from "@/lib/catalog";
import { q } from "@/lib/db";
import { savedList } from "@/lib/saved";
import { createSession, setSessionCookie } from "@/lib/session";
import { call, freshDb, resetCookies } from "../helpers";

const origin = { origin: "http://localhost:3000" };
let slug: string;
let other: string;

async function signIn() {
  await q("insert into leads (id, phone) values ('l1', '9000000001')");
  await call(async () => {
    await setSessionCookie(await createSession(q, "l1"));
    return new Response(null, { status: 204 });
  });
}
const save = (s: string) => call(POST, { body: { slug: s }, headers: origin });

beforeEach(async () => {
  await freshDb();
  resetCookies();
  invalidateCatalogue();
  [slug, other] = (await allProjects()).map((p) => p.slug);
});

describe("saved list", () => {
  test("needs sign-in", async () => {
    expect((await save(slug)).status).toBe(401);
    expect((await call(GET)).status).toBe(401);
    expect((await call(DELETE, { method: "DELETE", body: { slug }, headers: origin })).status).toBe(401);
    expect(await q("select 1 from saved_projects")).toEqual([]);
  });

  test("refuses another site and an unknown project", async () => {
    await signIn();
    expect((await call(POST, { body: { slug }, headers: { origin: "https://example.com" } })).status).toBe(403);
    expect((await save("no-such-project")).status).toBe(404);
  });

  test("saves once, lists and removes", async () => {
    await signIn();
    expect((await save(slug)).json.slugs).toEqual([slug]);
    await save(slug);
    expect((await save(other)).json.slugs.sort()).toEqual([slug, other].sort());
    expect((await call(GET)).json.slugs).toHaveLength(2);
    expect(await q("select slug from events where type = 'save' order by id")).toEqual([{ slug }, { slug: other }]);
    const after = await call(DELETE, { method: "DELETE", body: { slug }, headers: origin });
    expect(after.json.slugs).toEqual([other]);
  });

  test("shows what changed since it was saved, not before", async () => {
    await signIn();
    const [{ id }] = await q<{ id: number }>("select id from projects where slug = $1", [slug]);
    const change = (old: string, next: string, at = "now()") =>
      q(`insert into catalogue_changes (project_id, field, old, new, source, at) values ($1, 'possession', $2, $3, 'import', ${at})`, [id, old, next]);
    await change("2027-01", "2027-06", "now() - interval '1 day'");
    await save(slug);
    await change("2027-06", "2027-12");
    expect((await savedList("l1"))[0].changes).toEqual(["Possession: Jun 2027 to Dec 2027"]);
  });

  test("a hidden project stays on the list and can be removed", async () => {
    await signIn();
    await save(slug);
    await q("update projects set published = false where slug = $1", [slug]);
    invalidateCatalogue();
    expect((await savedList("l1"))[0].project).toBeUndefined();
    expect((await call(DELETE, { method: "DELETE", body: { slug }, headers: origin })).json.slugs).toEqual([]);
  });

  test("delete my data removes saves and alerts", async () => {
    await signIn();
    await save(slug);
    await q("insert into alerts (lead_id, project_id, changes) select lead_id, project_id, '{}' from saved_projects");
    expect((await call(remove, { method: "POST", headers: origin })).status).toBe(200);
    expect(await q("select 1 from saved_projects")).toEqual([]);
    expect(await q("select 1 from alerts")).toEqual([]);
  });
});
