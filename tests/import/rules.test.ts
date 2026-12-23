import { describe, expect, test } from "vitest";
import type { PhaseFacts } from "@/lib/import/extract";
import { checkPosition, filedNode, middleRate, outlineFor, pointKey, projectStatus, REASON, statusOf, tierFor, type Outline } from "@/lib/import/rules";

const TODAY = "2026-12-23";
const good: PhaseFacts = {
  registration_no: "P99900000001", project_key: "a", project_name: "A", phase_name: null, promoter_name: null, brand_name: null,
  project_type: "Residential", status: "Active", is_lapsed: false, is_deregistered: false, is_in_abeyance: false, completion_evidence: null,
  registration_date: null, original_completion_date: null, current_completion_date: "2028-06-30", tower_count: null, max_floors_proposed: null,
  max_floors_sanctioned: null, total_units: 40, residential_units: 40, non_residential_units: 0, sold_units: null, locality: null, taluka: null,
  pincode: null, region: null, lat: 19.05, lng: 73.05, geo_source: "geotag", geo_confidence: "high", pin_audit_verdict: null, verified_lat: null,
  verified_lng: null, maharera_url: null, rera_inspector_url: null, read_at: null,
};
const done = { completion_evidence: "oc_document" };
const built = { max_floors_proposed: 12 };

describe("tiers", () => {
  const detail = (what: string) => `${REASON.detail}: ${what}`;
  test.each<[string, Partial<PhaseFacts>[], boolean, string | null]>([
    ["everything known and trusted", [{}], true, null],
    ["position not trusted", [{}], false, REASON.position],
    ["lapsed", [{ is_lapsed: true }], true, REASON.lapsed],
    ["one phase of two lapsed", [{}, { is_lapsed: true }], true, `${REASON.lapsed} (1 of 2 phases)`],
    ["cancelled", [{ is_deregistered: true }], true, REASON.deregistered],
    ["in abeyance", [{ is_in_abeyance: true }], true, REASON.abeyance],
    ["plotted", [{ project_type: "Plotted Development" }], true, REASON.plotted],
    ["commercial", [{ project_type: "Commercial", residential_units: 0, non_residential_units: 40 }], true, REASON.commercial],
    ["a commercial phase beside a residential one", [{}, { project_type: "Commercial" }], true, null],
    ["19 flats", [{ residential_units: 19 }], true, REASON.small],
    ["20 flats", [{ residential_units: 20 }], true, null],
    ["small phases that add up", [{ residential_units: 12 }, { residential_units: 12 }], true, null],
    ["finished four years ago", [{ ...done, current_completion_date: "2022-12-01" }], true, REASON.old],
    ["finished three years ago to the day", [{ ...done, current_completion_date: "2023-12-23" }], true, null],
    ["an old phase beside one being built", [{ ...done, current_completion_date: "2019-01-01" }, {}], true, null],
    ["unknown type", [{ project_type: null }], true, detail("project type")],
    ["a type we do not recognise", [{ project_type: "Something else", ...built }], true, detail("project type")],
    ["\"Others\", with homes counted in a filed building", [{ project_type: "Others", ...built }], true, null],
    ["\"Others\", with homes but no building", [{ project_type: "Others" }], true, detail("project type")],
    ["\"Others\", with only a total", [{ project_type: "Others", ...built, residential_units: null }], true, detail("project type")],
    ["\"Others\", all shops", [{ project_type: "Others", ...built, residential_units: 0, non_residential_units: 40 }], true, REASON.commercial],
    ["a certificate filed, with the completion date still to come", [{ ...done }], true, detail("whether it is finished")],
    ["unknown units", [{ residential_units: null, total_units: null }], true, detail("number of flats")],
    ["mixed use with only a total", [{ project_type: "Mixed", residential_units: null }], true, detail("number of flats")],
    ["cancellation not known", [{ is_deregistered: null }], true, detail("whether the registration is in force")],
    ["no completion date", [{ current_completion_date: null }], true, detail("whether it is finished")],
    ["past its date with nothing to show it is finished", [{ current_completion_date: "2025-01-01" }], true, detail("whether it is finished")],
    ["a definite fact comes before an unknown one", [{ is_lapsed: true, project_type: null }], true, REASON.lapsed],
  ])("%s", (_, phases, trusted, reason) => {
    expect(tierFor(phases.map((p) => ({ ...good, ...p })), trusted, TODAY)).toEqual({ tier: reason ? "held" : "register", reason });
  });
});

test("a filed certificate or an inferred completion with a date still to come is neither finished nor being built", () => {
  const future = { current_completion_date: "2027-01-01" };
  expect(statusOf({ ...future, completion_evidence: "materialized" }, TODAY)).toBeNull();
  // One building's certificate, on a project whose other buildings are still going up.
  expect(statusOf({ ...future, completion_evidence: "oc_document" }, TODAY)).toBeNull();
  expect(statusOf({ ...future, completion_evidence: "form4" }, TODAY)).toBeNull();
  expect(statusOf({ ...future, completion_evidence: "portal_status" }, TODAY)).toBe("ready");
  expect(statusOf({ current_completion_date: "2025-01-01", completion_evidence: "materialized" }, TODAY)).toBe("ready");
  expect(projectStatus([{ ...good, completion_evidence: "portal_status" }, good], TODAY)).toBe("under-construction");
});

describe("positions", () => {
  const box = (w: number, s: number, e: number, n: number): Outline["boundary"] => ({ type: "Polygon", coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] });
  const town: Outline = { slug: "town", boundary: box(73, 19, 73.2, 19.2), confirmed: true };
  const check = (p: Partial<PhaseFacts>, outlines = [town], shared = new Map<string, number>()) => checkPosition([{ ...good, ...p }], shared, outlines);

  test("inside a confirmed outline is trusted", () => {
    expect(check({})).toEqual({ point: { lat: 19.05, lon: 73.05 }, node: "town", code: null });
  });
  test("a draft outline never trusts a pin", () => {
    expect(check({}, [{ ...town, confirmed: false }])).toMatchObject({ node: "town", code: "draft-boundary" });
  });
  test("a pincode's centre gives no pin at all, even with coordinates", () => {
    expect(check({ geo_source: "pinloc-centroid" })).toEqual({ point: null, node: null, code: "pincode-centre" });
    expect(check({ geo_confidence: "low" }).point).toBeNull();
  });
  test("three projects may share a point, four may not", () => {
    const key = pointKey({ lat: 19.05, lon: 73.05 });
    expect(check({}, [town], new Map([[key, 3]])).code).toBeNull();
    expect(check({}, [town], new Map([[key, 4]])).code).toBe("shared-point");
  });
  test("outside every outline, missing, or found wrong by hand", () => {
    expect(check({ lat: 18.5 }).code).toBe("outside");
    expect(check({ lat: null, lng: null, geo_source: null }).code).toBe("no-position");
    expect(check({ pin_audit_verdict: "wrong" }).code).toBe("audit-wrong");
  });
  test("a hand-checked position is used before the geocoded one", () => {
    expect(check({ pin_audit_verdict: "near", verified_lat: 19.1, verified_lng: 73.1 }).point).toEqual({ lat: 19.1, lon: 73.1 });
  });
  test("a smaller area inside a town's outline wins, unless it is only a draft", () => {
    const inner: Outline = { slug: "inner", boundary: box(73.04, 19.04, 73.06, 19.06), confirmed: false };
    const at = { lat: 19.05, lon: 73.05 };
    expect(outlineFor(at, [town, { ...inner, confirmed: true }])?.slug).toBe("inner");
    expect(outlineFor(at, [town, inner])?.slug).toBe("town");
    expect(outlineFor(at, [inner])).toBeNull();
    expect(check({}, [town, inner])).toMatchObject({ node: "town", code: null });
  });
  test("phases in different areas are not trusted", () => {
    const west: Outline = { slug: "west", boundary: box(72, 19, 72.9, 19.2), confirmed: true };
    expect(checkPosition([good, { ...good, lng: 72.5 }], new Map(), [town, west]).code).toBe("phases-apart");
  });
});

test("the middle rate counts agreements, not rows", () => {
  expect(middleRate([{ rate: 9000, sales: 3 }, { rate: 12000, sales: 10 }])).toEqual({ rate: 12000, sales: 13 });
});

test("place names match by known spellings only", () => {
  const slugs = new Set(["ulwe", "new-panvel"]);
  expect([" Ulawe ", "New Panvel", "Navi Mumbai", null].map((n) => filedNode(n, slugs))).toEqual(["ulwe", "new-panvel", null, null]);
});
