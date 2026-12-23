import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { POST as create } from "@/app/api/admin/projects/route";
import { PUT as area } from "@/app/api/admin/projects/[slug]/area/route";
import { POST as address } from "@/app/api/admin/projects/[slug]/address/route";
import { POST as checked } from "@/app/api/admin/projects/[slug]/checked/route";
import { PATCH as facts } from "@/app/api/admin/projects/[slug]/facts/route";
import { PUT as flats } from "@/app/api/admin/projects/[slug]/flats/route";
import { PUT as position } from "@/app/api/admin/projects/[slug]/position/route";
import { POST as price } from "@/app/api/admin/projects/[slug]/price/route";
import { POST as publish } from "@/app/api/admin/projects/[slug]/publish/route";
import { PUT as registrations } from "@/app/api/admin/projects/[slug]/registrations/route";
import { POST as tier } from "@/app/api/admin/projects/[slug]/tier/route";
import { today } from "@/lib/admin/fields";
import { queueAlerts } from "@/lib/alerts";
import { adminProject, getProject, invalidateCatalogue, movedTo } from "@/lib/catalog";
import { q } from "@/lib/db";
import { savedList } from "@/lib/saved";
import { freshDb } from "../helpers";
import { importOwned, projectId, publicSlugs, sample, send, signIn } from "./helpers";

let slug: string;
beforeEach(async () => {
  await freshDb();
  await signIn("data");
  slug = await sample();
});
afterEach(() => vi.unstubAllEnvs());

const changes = async () =>
  Object.fromEntries((await q<{ field: string; old: string; new: string; source: string }>("select field, old, new, source from catalogue_changes")).map((c) => [c.field, c]));
const NEW_PRICE = { rate: "12,345", source: "Cost sheet", note: "By phone" };

test("a price change writes a dated price, the change log and the audit, and moves last checked", async () => {
  await getProject(slug); // the public copy is now in memory, and must not outlive the save
  const before = (await adminProject(slug))!;
  const id = await projectId(slug);
  const cheapest = (await q<{ id: number; price: number }>("select id, price from configurations where project_id = $1 order by price, id limit 1", [id]))[0];
  const register = await importOwned();

  const r = await send(price, { params: { slug }, body: { ...NEW_PRICE, prices: { [cheapest.id]: cheapest.price - 100000 } } });
  expect(r.json).toEqual({ current: true });

  expect(await q("select rate, source, note from price_points where project_id = $1 and on_date = $2::date", [id, today()]))
    .toEqual([{ rate: 12345, source: "Cost sheet", note: "By phone" }]);
  const log = await changes();
  // Buyer alerts read these names, and the values as plain rupees.
  expect(log.ratePerSqft).toEqual({ field: "ratePerSqft", old: String(before.ratePerSqft), new: "12345", source: "staff:data@example.com" });
  expect(log.priceMin).toMatchObject({ old: String(cheapest.price), new: String(cheapest.price - 100000) });
  expect(await q("select who from audit where action = 'price_change' and target = $1", [`project:${slug}`])).toEqual([{ who: "data@example.com" }]);
  expect(await getProject(slug)).toMatchObject({ ratePerSqft: 12345, lastChecked: today(), priceSource: "Cost sheet" });
  expect(await importOwned()).toBe(register);
});

test("the highest flat price and the possession month are logged in the form alerts expect", async () => {
  const id = await projectId(slug);
  const list = await q<{ id: number; bhk: number; carpet: number; price: number; rent: number }>("select id, bhk, carpet, price, rent from configurations where project_id = $1 order by price", [id]);
  const top = list.at(-1)!;
  expect((await send(flats, { method: "PUT", params: { slug }, body: list.map((c) => (c === top ? { ...c, price: c.price + 5 } : c)) })).status).toBe(200);
  expect((await send(facts, { method: "PATCH", params: { slug }, body: { possession: "2031-03" } })).status).toBe(200);
  const log = await changes();
  expect(log.priceMax).toMatchObject({ old: String(top.price), new: String(top.price + 5) });
  expect(log.possession.new).toBe("2031-03");
  expect(log.possession.old).toMatch(/^\d{4}-\d{2}$/);
});

test("a second price on one date needs the correction box, and an old date fills in history only", async () => {
  await send(price, { params: { slug }, body: NEW_PRICE });
  expect((await send(price, { params: { slug }, body: { ...NEW_PRICE, rate: 13000 } })).status).toBe(409);
  expect((await send(price, { params: { slug }, body: { ...NEW_PRICE, rate: 13000, replace: true } })).status).toBe(200);
  expect((await send(price, { params: { slug }, body: { ...NEW_PRICE, rate: 9000, on_date: "2019-05-01" } })).json).toEqual({ current: false });
  expect((await adminProject(slug))!.ratePerSqft).toBe(13000);
  expect((await send(price, { params: { slug }, body: { ...NEW_PRICE, on_date: "2099-01-01" } })).status).toBe(400);
});

test("checked today moves the date and nothing else", async () => {
  await q("update project_staff set last_checked = '2026-01-01'");
  const before = (await adminProject(slug))!;
  expect((await send(checked, { params: { slug } })).status).toBe(200);
  const after = (await adminProject(slug))!;
  expect(after.lastChecked).toBe(today());
  expect({ ...after, staff: { ...after.staff, last_checked: "" }, lastChecked: "", daysUnchecked: 0, updatedAt: "", stale: false })
    .toEqual({ ...before, staff: { ...before.staff, last_checked: "" }, lastChecked: "", daysUnchecked: 0, updatedAt: "", stale: false });
  expect(await q("select 1 from catalogue_changes")).toEqual([]);
});

test("a new project cannot be published until every rule passes", async () => {
  const made = await send(create, { body: { name: "Test Towers", developer: "Test Homes", node: "ulwe" } });
  expect(made.json).toEqual({ slug: "test-towers-ulwe" });
  const params = { slug: "test-towers-ulwe" };
  const refused = await send(publish, { params, body: { published: true } });
  expect(refused.status).toBe(409);
  expect(refused.json.reasons.length).toBeGreaterThan(4);
  expect((await adminProject(params.slug))!.published).toBe(false);

  const ok = async (h: Parameters<typeof send>[0], method: string, body: unknown) => {
    const r = await send(h, { method, params, body });
    expect(r.json, r.text).not.toHaveProperty("error");
  };
  await ok(facts, "PATCH", { status: "ready" });
  await ok(registrations, "PUT", [{ rera_no: "p52000099999", qr_url: "https://maharera.maharashtra.gov.in/test" }]);
  await ok(price, "POST", NEW_PRICE);
  await ok(tier, "POST", { tier: "full" });
  const { json: { reasons } } = await send(publish, { params, body: { published: true } });
  for (const what of ["position", "floors", "floor rise", "first floor with a rise", "parking", "other charges", "maintenance", "no flats"])
    expect(reasons.join("\n"), what).toContain(what);
  await ok(flats, "PUT", [{ bhk: "2", carpet: "650", price: "78,00,000", rent: "" }]);
  await ok(facts, "PATCH", { floors: "12", floor_rise: "40", floor_rise_from: "5", parking: "3,00,000", other_charges: "0", maintenance_per_sqft: "4" });
  await ok(position, "PUT", { lat: "18.975", lon: "73.026", checked: true });
  expect(await publicSlugs()).not.toContain(params.slug);
  await ok(publish, "POST", { published: true });
  expect(await publicSlugs()).toContain(params.slug);
  const [row] = await q<{ position_checked_by: string; position_checked_at: Date }>("select position_checked_by, position_checked_at from projects where slug = $1", [params.slug]);
  expect(row.position_checked_by).toBe("data@example.com");
  expect(row.position_checked_at).toBeInstanceOf(Date);

  await ok(publish, "POST", { published: false });
  expect(await publicSlugs()).not.toContain(params.slug);
});

test("a rate recorded on a public Register project reaches no buyer until the project is Full", async () => {
  await getProject(slug);
  const id = await projectId(slug);
  await send(tier, { params: { slug }, body: { tier: "register" } });
  await q("update project_register set price_source = 'Registered agreements' where project_id = $1", [id]);
  expect((await adminProject(slug))!.isPublic).toBe(true);
  await q("insert into leads (id, phone, consent_alerts) values ('b1', '9000000001', true)");
  await q("insert into saved_projects (lead_id, project_id) values ('b1', $1)", [id]);
  await q("delete from catalogue_changes");

  expect((await send(price, { params: { slug }, body: NEW_PRICE })).status).toBe(200);
  const [flat] = await q<{ id: number; price: number }>("select id, price from configurations where project_id = $1", [id]);
  await send(price, { params: { slug }, body: { ...NEW_PRICE, replace: true, prices: { [flat.id]: flat.price + 1 } } });
  expect(await q("select field from catalogue_changes where field in ('ratePerSqft', 'priceMin', 'priceMax', 'configs')")).toEqual([]);
  expect(await queueAlerts()).toBe(0);
  expect((await savedList("b1"))[0]).toMatchObject({ project: { ratePerSqft: null }, changes: [] });

  await send(tier, { params: { slug }, body: { tier: "full" } });
  expect((await changes()).ratePerSqft).toMatchObject({ old: null, new: "12345" });
  expect(await queueAlerts()).toBe(1);
});

test("confirming the tier or area the import chose makes it staff's", async () => {
  // The trigger notes who changed what, so the marks are cleared in a second step.
  await q("update projects set tier = 'register', tier_set_by = null, node_set_by = null where slug = $1", [slug]);
  await q("update projects set tier_set_by = null, node_set_by = null where slug = $1", [slug]);
  const set = async () => (await q("select tier_set_by, node_set_by from projects where slug = $1", [slug]))[0];
  expect(await set()).toEqual({ tier_set_by: null, node_set_by: null });
  await send(tier, { params: { slug }, body: { tier: "register" } });
  expect(await set()).toEqual({ tier_set_by: "staff", node_set_by: null });
  expect((await send(area, { method: "PUT", params: { slug }, body: { node: "panvel" } })).status).toBe(200);
  expect(await set()).toEqual({ tier_set_by: "staff", node_set_by: "staff" });
});

test("a save clears every page that can show the project, in as many calls as that takes, and nothing when no visitor would see a difference", async () => {
  await getProject(slug);
  const bodies: { files?: string[]; purge_everything?: boolean }[] = [];
  vi.stubGlobal("fetch", async (_: string, o: { body: string }) => { bodies.push(JSON.parse(o.body)); return new Response("{}"); });
  vi.stubEnv("CF_ZONE_ID", "zone");
  vi.stubEnv("CF_PURGE_TOKEN", "token");
  // Taking the project away ends some of the pages it was on. They have to go too.
  await send(publish, { params: { slug }, body: { published: false } });
  const cleared = () => bodies.splice(0).flatMap((b) => b.files ?? ["everything"]).map((f) => (f === "everything" ? f : new URL(f).pathname));
  const paths = cleared();
  expect(paths).toEqual(expect.arrayContaining([
    "/", "/api/pins", `/projects/${slug}`, "/navi-mumbai/panvel", "/navi-mumbai/panvel/2-bhk", "/navi-mumbai/near/panvel-station", "/compare/panvel-vs-ulwe",
  ]));

  await q("insert into projects (slug, node, tier, published, lat, lon, position_checked) select 'extra-' || n, 'panvel', 'register', true, 18.97, 73.12, true from generate_series(1, 400) n");
  await q("insert into project_register (project_id, name, developer, status, price_source, read_on) select id, slug, 'Filed Builder', 'under-construction', 'MahaRERA', current_date from projects where slug like 'extra-%'");
  await q("insert into phases (project_id, rera_no) select id, slug from projects where slug like 'extra-%'");
  await q("insert into phase_register (phase_id, qr_url) select id, 'https://example.test/1' from phases where rera_no like 'extra-%'");
  invalidateCatalogue();
  // Not switched on yet, so a change to it shows nowhere.
  await send(facts, { method: "PATCH", params: { slug }, body: { description: "Not out yet" } });
  expect(bodies).toEqual([]);
  await send(publish, { params: { slug }, body: { published: true } });
  expect(bodies.length).toBeGreaterThan(1);
  expect(bodies.every((b) => b.files && b.files.length <= 30)).toBe(true);
  expect(cleared()).toEqual(expect.arrayContaining([`/projects/${slug}`, "/navi-mumbai/panvel"]));
  await send(facts, { method: "PATCH", params: { slug }, body: { description: "Out now" } });
  expect(cleared()).toContain(`/projects/${slug}`);
  await send(facts, { method: "PATCH", params: { slug }, body: { description: "Out now" } });
  expect(bodies).toEqual([]);
  vi.unstubAllGlobals();
});

test("holding a project needs a reason", async () => {
  expect((await send(tier, { params: { slug }, body: { tier: "held" } })).status).toBe(400);
  expect((await send(tier, { params: { slug }, body: { tier: "held", reason: "Mandate ended" } })).status).toBe(200);
  expect(await adminProject(slug)).toMatchObject({ tier: "held", heldReason: "Mandate ended", isPublic: false });
});

test("a position is filed by a confirmed boundary, never by a draft one", async () => {
  const box = JSON.stringify({ type: "Polygon", coordinates: [[[73, 18.9], [73.05, 18.9], [73.05, 19], [73, 19], [73, 18.9]]] });
  await q("update nodes set boundary = $1, boundary_status = 'draft' where slug = 'ulwe'", [box]);
  const body = { lat: 18.95, lon: 73.02, checked: true };
  expect((await send(position, { method: "PUT", params: { slug }, body })).json).toEqual({ node: "panvel" });
  await q("update nodes set boundary_status = 'confirmed' where slug = 'ulwe'");
  expect((await send(position, { method: "PUT", params: { slug }, body })).json).toEqual({ node: "ulwe" });
});

test("where two confirmed outlines hold the pin, the smaller area is chosen, whichever comes first", async () => {
  const square = (r: number) =>
    JSON.stringify({ type: "Polygon", coordinates: [[[73 - r, 18.95 - r], [73 + r, 18.95 - r], [73 + r, 18.95 + r], [73 - r, 18.95 + r], [73 - r, 18.95 - r]]] });
  const body = { lat: 18.95, lon: 73, checked: true };
  for (const [small, large] of [["ulwe", "panvel"], ["panvel", "ulwe"]]) {
    await q("update nodes set boundary = $1, boundary_status = 'confirmed' where slug = $2", [square(0.01), small]);
    await q("update nodes set boundary = $1, boundary_status = 'confirmed' where slug = $2", [square(0.04), large]);
    expect((await send(position, { method: "PUT", params: { slug }, body })).json).toEqual({ node: small });
  }
});

test("changing the address keeps the old one, and no other project can take it", async () => {
  expect((await send(address, { params: { slug }, body: { slug: "new-address" } })).json).toEqual({ slug: "new-address" });
  expect(await q("select a.slug from slug_aliases a join projects p on p.id = a.project_id where p.slug = 'new-address'")).toEqual([{ slug }]);
  expect(await movedTo(slug)).toBe("new-address");
  const other = (await publicSlugs()).find((s) => s !== "new-address")!;
  expect((await send(address, { params: { slug: other }, body: { slug } })).status).toBe(409);
  expect((await send(address, { params: { slug: other }, body: { slug: "new-address" } })).status).toBe(409);
  // Going back is allowed, and leaves no address pointing at itself.
  expect((await send(address, { params: { slug: "new-address" }, body: { slug } })).status).toBe(200);
  expect(await q("select slug from slug_aliases")).toEqual([{ slug: "new-address" }]);
});

test("facts override the register and clearing them brings it back; the register is never written", async () => {
  const register = await importOwned();
  const name = (await adminProject(slug))!.name;
  await send(facts, { method: "PATCH", params: { slug }, body: { name: "Our Name", amenities: "Pool\nGym\nPool" } });
  expect(await adminProject(slug)).toMatchObject({ name: "Our Name", amenities: ["Pool", "Gym"] });
  await send(facts, { method: "PATCH", params: { slug }, body: { name: "" } });
  expect((await adminProject(slug))!.name).toBe(name);
  const [phase] = await q<{ id: number; rera_no: string }>("select id, rera_no from phases where project_id = $1", [await projectId(slug)]);
  expect((await send(registrations, { method: "PUT", params: { slug }, body: [] })).status).toBe(400);
  expect((await send(registrations, { method: "PUT", params: { slug }, body: [{ id: phase.id, rera_no: "P52000000001" }] })).status).toBe(400);
  expect((await send(registrations, { method: "PUT", params: { slug }, body: [{ ...phase, name: "Phase 1", qr_url: "https://evil.example/" }] })).status).toBe(400);
  expect((await send(registrations, { method: "PUT", params: { slug }, body: [{ ...phase, name: "Phase 1", qr_url: "" }] })).status).toBe(200);
  expect(await importOwned()).toBe(register);
});

test("a checked pin outside its area's outline is saved only when staff confirm it, and the audit says so", async () => {
  const box = (w: number, s: number, e: number, n: number) => JSON.stringify({ type: "Polygon", coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] });
  const outline = "update nodes set boundary = $2, boundary_status = 'confirmed' where slug = $1";
  await q(outline, ["panvel", box(73.08, 18.97, 73.14, 19.01)]);
  await q(outline, ["ulwe", box(73.0, 18.95, 73.05, 18.99)]);
  const params = { slug };
  const put = (lat: number, lon: number, confirmed?: boolean) => send(position, { method: "PUT", params, body: { lat, lon, checked: true, confirmed } });
  const stored = async () => (await q<{ node: string | null; lat: number }>("select node, lat from projects where slug = $1", [slug]))[0];
  const before = await stored();
  expect(before.node).toBe("panvel");

  for (const [lat, lon, moveTo] of [[19.2, 73.2, null], [18.97, 73.02, "Ulwe"]] as const) {
    const refused = await put(lat, lon);
    expect(refused.status).toBe(409);
    expect(refused.json).toMatchObject({ error: "This pin is outside the outline of Panvel. Move the pin, or change the area first.", confirm: { moveTo } });
  }
  expect(await stored()).toEqual(before);
  expect(await q("select 1 from audit where action = 'project_position'")).toEqual([]);

  expect((await put(19.2, 73.2, true)).json).toEqual({ node: null });
  expect(await publicSlugs()).not.toContain(slug);
  const [{ detail }] = await q<{ detail: Record<string, unknown> }>("select detail from audit where action = 'project_position'");
  expect(detail.confirmed_outside_outline).toBe("Panvel");
});

test("a project that is missing only its status is told exactly that", async () => {
  await send(create, { body: { name: "Test Towers", developer: "Test Homes", node: "ulwe" } });
  expect((await adminProject("test-towers-ulwe"))!.reasons.map((r) => r.text)).toContain("The status is missing.");
});
