import { beforeEach, describe, expect, test } from "vitest";
import { GET as pinsRoute } from "@/app/api/pins/route";
import projectsJson from "@/data/projects.json";
import placesJson from "@/data/places.json";
import {
  adminProject, adminProjects, allCards, allPlaces, allProjects, getProject, invalidateCatalogue, localityTrend, logChanges, movedTo,
  projectName, roadLinks,
} from "@/lib/catalog";
import { hasCosts } from "@/lib/cost";
import { listingFor } from "@/components/NodeListing";
import { q, tx } from "@/lib/db";
import { PAGE_SIZE, pageNumber, pageOf } from "@/lib/filters";
import { price } from "@/lib/format";
import { packPins, unpackPins } from "@/lib/pins";
import type { Card } from "@/lib/types";
import { loadPlaces } from "@/scripts/load-reference-data.mjs";
import { removeSample } from "@/scripts/load-sample-data.mjs";
import { call, freshDb } from "../helpers";

const SLUG = "sahyadri-greens-panvel";

beforeEach(async () => {
  await freshDb();
  invalidateCatalogue();
});

const reload = async (slug = SLUG) => {
  invalidateCatalogue();
  return getProject(slug);
};
const idOf = async (slug = SLUG) => (await q<{ id: number }>("select id from projects where slug = $1", [slug]))[0].id;

/** A project as the import would create it: register facts only. */
async function registerProject() {
  const [{ id }] = await q<{ id: number }>(
    `insert into projects (slug, node, tier, published, lat, lon, position_checked)
     values ('filed-only', 'ulwe', 'register', true, 18.97, 73.02, true) returning id`,
  );
  await q(
    `insert into project_register (project_id, name, developer, status, possession, towers, floors, units, price_source, read_on)
     values ($1, 'Filed Only', 'Filed Builder', 'under-construction', '2029-03-31', 2, 20, 160, 'Registered agreements', current_date)`,
    [id],
  );
  const [phase] = await q<{ id: number }>("insert into phases (project_id, rera_no) values ($1, 'TEST-1') returning id", [id]);
  await q(
    `insert into phase_register (phase_id, promoter, qr_url, possession, possession_history, units, sold, progress_pct)
     values ($1, 'Filed Builder LLP', 'https://example.test/1', '2029-03-31', '[{"date":"2028-03-31","recordedOn":"2024-01-01"}]', 160, 40, 35.5)`,
    [phase.id],
  );
  await q("insert into register_configurations (phase_id, bhk, carpet, units, sold) values ($1, 2, 610.5, 160, 40)", [phase.id]);
  return id;
}

describe("sample load", () => {
  test("round trip: what comes out is what the JSON holds", async () => {
    const projects = await allProjects();
    expect(projects).toHaveLength(projectsJson.length);
    expect(await allPlaces()).toHaveLength(placesJson.length);
    for (const raw of projectsJson) {
      const p = projects.find((x) => x.slug === raw.slug)!;
      const { tour3d, ...rest } = raw as typeof raw & { tour3d?: boolean };
      expect(p).toMatchObject({ ...rest, tour3d: tour3d ?? false, tier: "full" });
    }
    expect((await localityTrend("panvel")).points[0]).toEqual({ year: 2017, rate: 5600 });
    expect((await roadLinks(projects[0].id))?.drives.length).toBeGreaterThan(0);
  });

  test("does not run when anything is in the table", async () => {
    await registerProject();
    expect((await allProjects()).map((p) => p.slug)).toEqual(["filed-only"]);
    // The stations are real, so a database of real projects gets them all the same.
    expect(await allPlaces()).toHaveLength(placesJson.length);
    expect((await allCards())[0].station).not.toBeNull();
  });
});

test("places: loading again changes nothing, and the table follows the file", async () => {
  await tx((t) => loadPlaces(t, placesJson));
  const rows = () => q<{ id: number; name: string }>("select id, name from places order by id");
  const before = await rows();
  expect(await tx((t) => loadPlaces(t, placesJson))).toEqual({ added: 0, removed: 0 });
  expect(await rows()).toEqual(before);
  const [first, ...rest] = placesJson;
  expect(await tx((t) => loadPlaces(t, [...rest, { ...first, name: "New name" }]))).toEqual({ added: 1, removed: 1 });
  await expect(tx((t) => loadPlaces(t, []))).rejects.toThrow("empty");
});

test("the sample can be taken out without touching a real project", async () => {
  await allProjects();
  await registerProject();
  expect(await tx((t) => removeSample(t))).toEqual({ projects: projectsJson.length, leads: 0 });
  invalidateCatalogue();
  expect((await adminProjects()).map((p) => p.slug)).toEqual(["filed-only"]);
  expect(await q("select 1 from places")).toHaveLength(placesJson.length);
});

describe("merged read model", () => {
  test("a re-import changes register facts and leaves staff's alone", async () => {
    const before = (await getProject(SLUG))!;
    const id = await idOf();
    await q("update project_staff set name = 'Name staff chose' where project_id = $1", [id]);
    // Everything the import may write, all at once.
    await q(
      `update project_register set name = 'Name as filed', developer = 'New brand', possession = '2030-01-31', units = 999,
         price_source = 'Registered agreements', read_on = '2027-01-01' where project_id = $1`,
      [id],
    );
    await q("insert into registered_prices (project_id, quarter, rate, sales) values ($1, '2026-07-01', 9000, 12)", [id]);
    const after = (await reload())!;
    expect(after).toMatchObject({ developer: "New brand", possession: "2030-01", units: 999, name: "Name staff chose" });
    expect(after.registeredPrices).toEqual([{ quarter: "2026-07-01", rate: 9000, sales: 12 }]);
    for (const k of ["configs", "priceHistory", "ratePerSqft", "floorRise", "parking", "otherCharges", "amenities", "priceSource", "lastChecked"] as const) {
      expect(after[k]).toEqual(before[k]);
    }
    // Clearing the override brings the register's value back.
    await q("update project_staff set name = null where project_id = $1", [id]);
    expect((await reload())!.name).toBe("Name as filed");
  });

  test("a Register project has facts and no asking prices, even if staff typed some", async () => {
    const id = await registerProject();
    await q("insert into configurations (project_id, bhk, carpet, price) values ($1, 2, 600, 7000000)", [id]);
    const p = (await reload("filed-only"))!;
    expect(p).toMatchObject({ tier: "register", configs: [], ratePerSqft: null, reraNo: "TEST-1" });
    expect(hasCosts(p)).toBe(false);
    expect(p.phases[0]).toMatchObject({ promoter: "Filed Builder LLP", sold: 40, progressPct: 35.5, unitMix: [{ bhk: 2, carpet: 610.5, units: 160, sold: 40 }] });
    expect((await allCards())[0]).toMatchObject({ bhks: [2], priceMin: null, priceMax: null });
  });

  test("updated_at moves for a real change and not for a nightly read that found nothing", async () => {
    await allProjects();
    const id = await idOf();
    await q("update projects set updated_at = '2020-01-01'"); // the trigger overwrites this only if something else changed
    const stamp = async () => (await q<{ updated_at: Date }>("select updated_at from projects where id = $1", [id]))[0].updated_at.getUTCFullYear();
    expect(await stamp()).toBe(2020);
    await q("update project_register set read_on = current_date where project_id = $1", [id]);
    expect(await stamp()).toBe(2020);
    await q("update phase_register set sold = 5 where phase_id in (select id from phases where project_id = $1)", [id]);
    expect(await stamp()).toBeGreaterThan(2020);
  });

  test("deleting a project takes its rows with it", async () => {
    await allProjects();
    await q("delete from projects where slug = $1", [SLUG]);
    expect(await reload()).toBeUndefined();
    expect(await q("select 1 from phases h left join projects p on p.id = h.project_id where p.id is null")).toEqual([]);
  });
});

describe("what the public sees", () => {
  test("a Full project with a charge not entered is not public, and has no cost", async () => {
    await allProjects();
    await q("update project_staff set parking = null, other_charges = 0 where project_id = $1", [await idOf()]);
    expect(await reload()).toBeUndefined();
    const p = (await adminProject(SLUG))!;
    expect(p.reasons).toEqual([{ code: "costs", text: "The cost sheet is not complete: enter parking. Enter 0 if there is no charge." }]);
    expect(p).toMatchObject({ parking: null, otherCharges: 0 });
    expect(hasCosts(p)).toBe(false);
  });

  test("a filter page's range is of the flats it is about", async () => {
    const flats = (await allProjects()).filter((p) => p.node === "panvel").flatMap((p) => p.configs).filter((c) => c.bhk === 2).map((c) => c.price);
    const { range } = (await listingFor("panvel", "2-bhk"))!;
    expect(range).toBe(`${price(Math.min(...flats))} to ${price(Math.max(...flats))}`);
    expect(range).not.toBe((await listingFor("panvel"))!.range);
  });

  test("hidden, held and incomplete projects are left out, and admin sees them with reasons", async () => {
    await allProjects();
    const [a, b, c] = projectsJson.map((p) => p.slug);
    await q("update projects set published = false where slug = $1", [a]);
    await q("update projects set tier = 'held', held_reason = 'lapsed' where slug = $1", [b]);
    await q("update phases set rera_no = null where project_id = $1", [await idOf(c)]);
    for (const slug of [a, b, c]) expect(await reload(slug)).toBeUndefined();
    const all = await adminProjects();
    expect(all).toHaveLength(projectsJson.length);
    expect(all.filter((p) => !p.isPublic).map((p) => p.slug)).toEqual([a, b, c]);
    expect((await adminProject(a))!.reasons).toEqual([]);
    expect((await adminProject(b))!.reasons[0].text).toBe("Held: lapsed");
    expect((await adminProject(c))!.reasons[0].code).toBe("rera");
    expect(await adminProjects({ tier: "held" })).toHaveLength(1);
    expect((await adminProjects({ search: "SAHYADRI" })).map((p) => p.slug)).toContain(SLUG);
    expect(await adminProjects({ limit: 2, offset: 1 })).toHaveLength(2);
  });

  test("a node that is not published takes its projects off the site", async () => {
    await allProjects();
    await q("update nodes set published = false where slug = 'ulwe'");
    invalidateCatalogue();
    expect((await allProjects()).some((p) => p.node === "ulwe")).toBe(false);
  });

  test("pictures without a permission stay out", async () => {
    await allProjects();
    await q("insert into media (project_id, kind, url, alt, permission) values ($1, 'photo', '/a', 'A', null), ($1, 'photo', '/b', 'B', 'Email, 3 Jan')", [await idOf()]);
    expect((await reload())!.media.map((m) => m.url)).toEqual(["/b"]);
    expect((await adminProject(SLUG))!.media).toHaveLength(2);
  });

  test("an old slug points at the present one", async () => {
    await allProjects();
    await q("update projects set slug = 'new-name' where slug = $1", [SLUG]);
    await q("insert into slug_aliases (slug, project_id) values ($1, $2)", [SLUG, await idOf("new-name")]);
    expect(await reload()).toBeUndefined();
    expect(await movedTo(SLUG)).toBe("new-name");
    expect(await projectName(SLUG)).toBe("Sahyadri Greens");
    expect(await movedTo("never-existed")).toBeUndefined();
  });

  test("reads are held until invalidated", async () => {
    const before = (await getProject(SLUG))!.name;
    await q("update project_staff set name = 'Changed' where project_id = $1", [await idOf()]);
    expect((await getProject(SLUG))!.name).toBe(before);
    expect((await reload())!.name).toBe("Changed");
  });
});

test("logChanges keeps only what moved", async () => {
  await allProjects();
  const id = await idOf();
  await tx((t) => logChanges(t, id, "import", [{ field: "possession", old: "2028-06", new: "2029-01" }, { field: "units", old: 352, new: 352 }]));
  expect(await q("select field, old, new, source from catalogue_changes")).toEqual([{ field: "possession", old: "2028-06", new: "2029-01", source: "import" }]);
});

test("GET /api/pins sends every card, bounded, and answers 304 to a repeat", async () => {
  const first = await call(pinsRoute, { url: "/api/pins" });
  // What the browser unpacks is what the server holds, but for places rounded to about a metre and ten metres.
  const near = (c: Card) => ({ ...c, lat: expect.closeTo(c.lat, 4), lon: expect.closeTo(c.lon, 4), tour3d: Boolean(c.tour3d), station: c.station && { ...c.station, km: expect.closeTo(c.station.km, 2) } });
  expect(unpackPins(first.json)).toEqual((await allCards()).map(near));
  expect(first.json.pins).toHaveLength(projectsJson.length);
  expect(first.headers.get("cache-control")).toContain("public");
  const again = await call(pinsRoute, { url: "/api/pins", headers: { "if-none-match": first.headers.get("etag")! } });
  expect(again.status).toBe(304);
});

test("pages of a list", () => {
  const list = Array.from({ length: PAGE_SIZE + 1 }, (_, i) => i);
  expect(pageOf(list, 1)).toMatchObject({ page: 1, pages: 2 });
  expect(pageOf(list, 2)!.items).toEqual([PAGE_SIZE]);
  expect(pageOf(list, 3)).toBeNull();
  expect(pageOf([], 1)).toMatchObject({ items: [], pages: 1 });
  expect(pageNumber(undefined)).toBe(1);
  for (const bad of ["0", "-1", "1.5", "x", ["1", "2"]]) expect(pageOf(list, pageNumber(bad))).toBeNull();
});

test("pins: a project with nothing optional, and one whose address does not follow its name", () => {
  const bare: Card = {
    slug: "old-address", name: "Bare", developer: "D", node: "ulwe", nodeName: "Ulwe", tier: "register", lat: 18.975, lon: 73.026, status: "ready",
    possession: "", towers: 0, floors: 0, bhks: [0, 4], priceMin: null, priceMax: null, ratePerSqft: null, station: null, lastChecked: "2026-01-01", tour3d: false,
  };
  const near = { ...bare, lat: expect.closeTo(bare.lat, 5), lon: expect.closeTo(bare.lon, 5) };
  expect(unpackPins(JSON.parse(JSON.stringify(packPins([bare, { ...bare, slug: "bare-ulwe" }]))))).toEqual([near, { ...near, slug: "bare-ulwe" }]);
});
