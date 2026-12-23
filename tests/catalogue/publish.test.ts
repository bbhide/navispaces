import { describe, expect, test } from "vitest";
import { publishCheck, type PublishInput } from "@/lib/publish";

const now = new Date("2027-03-01T12:00:00+05:30");
const good: PublishInput = {
  tier: "full", name: "Test Towers", developer: "Test Builder", status: "ready", node: "panvel", lat: 19, lon: 73.1,
  positionChecked: true, phases: [{ reraNo: "P1", qrUrl: "https://example.test/p1" }], priceSource: "Cost sheet",
  lastChecked: "2027-02-20", sample: false, costs: { floors: 12, floorRise: 0, parking: 300000, otherCharges: 0, maintenancePerSqft: 4 },
  floorRiseFrom: null, flats: [{ carpet: 650, price: 7_800_000 }],
};
const codes = (patch: Partial<PublishInput>) => publishCheck({ ...good, ...patch }, now).reasons.map((r) => r.code);
const daysAgo = (n: number) => new Date(Date.UTC(2027, 2, 1) - n * 864e5).toISOString().slice(0, 10);

describe("publishCheck", () => {
  test("passes a complete project in either public tier", () => {
    expect(publishCheck(good, now)).toEqual({ reasons: [], stale: false, daysUnchecked: 9 });
    expect(codes({ tier: "register" })).toEqual([]);
  });

  test("names each missing thing", () => {
    expect(codes({ phases: [] })).toEqual(["rera", "qr"]);
    expect(codes({ phases: [...good.phases, { reraNo: " ", qrUrl: "x" }] })).toEqual(["rera"]);
    expect(codes({ phases: [...good.phases, { reraNo: "P2", qrUrl: null }] })).toEqual(["qr"]);
    expect(codes({ priceSource: "" })).toEqual(["price-source"]);
    expect(codes({ lastChecked: null })).toEqual(["last-checked"]);
    expect(codes({ positionChecked: false })).toEqual(["position"]);
    expect(codes({ lat: null })).toEqual(["position"]);
    expect(codes({ node: null })).toEqual(["node"]);
    expect(codes({ name: null })).toEqual(["facts"]);
    const said = (o: object) => publishCheck({ ...good, ...o }, now).reasons.find((r) => r.code === "facts")?.text;
    expect(said({ name: " " })).toBe("The name is missing.");
    expect(said({ status: null })).toBe("The status is missing.");
    expect(said({ name: null, status: null })).toBe("The name and status are missing.");
  });

  test("a Full page needs every part of the cost; 0 is an answer, except for floors", () => {
    expect(codes({ costs: { ...good.costs, floors: 0 } })).toEqual(["costs"]);
    const none = { floors: null, floorRise: null, parking: null, otherCharges: null, maintenancePerSqft: null };
    expect(codes({ costs: none })).toEqual(Array(6).fill("costs"));
    expect(codes({ tier: "register", costs: none, flats: [] })).toEqual([]);
  });

  test("a Full page needs a flat with its carpet area and price, and the first floor with a rise if there is a rise", () => {
    expect(codes({ flats: [] })).toEqual(["flats"]);
    expect(codes({ flats: [{ carpet: 650, price: null }, { carpet: null, price: 7_800_000 }] })).toEqual(["flats"]);
    const rise = { ...good.costs, floorRise: 40 };
    expect(codes({ costs: rise })).toEqual(["costs"]);
    expect(codes({ costs: rise, floorRiseFrom: 5 })).toEqual([]);
  });

  test("everything missing is said at once, each thing once", () => {
    const { reasons } = publishCheck({
      ...good, name: null, developer: null, node: null, lat: null, phases: [], priceSource: null, lastChecked: null, flats: [],
      costs: { floors: null, floorRise: null, parking: null, otherCharges: null, maintenancePerSqft: null },
    }, now);
    expect(new Set(reasons.map((r) => r.code))).toEqual(new Set(["facts", "developer", "node", "position", "rera", "qr", "price-source", "costs", "flats", "last-checked"]));
    expect(new Set(reasons.map((r) => r.text)).size).toBe(reasons.length);
  });

  test("a price needs its source only where the page shows a price", () => {
    expect(codes({ tier: "full", priceSource: null, registeredPrices: [] })).toEqual(["price-source"]);
    expect(codes({ tier: "register", priceSource: null, registeredPrices: [] })).toEqual([]);
    expect(codes({ tier: "register", priceSource: null, registeredPrices: [{ rate: 9000 }] })).toEqual(["price-source"]);
    expect(codes({ tier: "register", priceSource: "Registered agreements", registeredPrices: [{ rate: 9000 }] })).toEqual([]);
    // The read date is the other half of that source.
    expect(codes({ tier: "register", priceSource: "Registered agreements", registeredPrices: [{ rate: 9000 }], lastChecked: null })).toEqual(["last-checked"]);
  });

  test("a registered promoter will do where there is no developer, and nothing else will", () => {
    const [phase] = good.phases;
    expect(codes({ tier: "register", developer: null, phases: [{ ...phase, promoter: "Filing Co LLP" }] })).toEqual([]);
    expect(codes({ tier: "register", developer: null })).toEqual(["developer"]);
    expect(codes({ tier: "register", developer: " ", phases: [{ ...phase, promoter: " " }] })).toEqual(["developer"]);
  });

  test("a held project is never public, and says why", () => {
    const { reasons } = publishCheck({ ...good, tier: "held", heldReason: "registration lapsed" }, now);
    expect(reasons).toEqual([{ code: "held", text: "Held: registration lapsed" }]);
  });

  test("is flagged from day 30 and hidden from day 45", () => {
    const at = (n: number) => publishCheck({ ...good, lastChecked: daysAgo(n) }, now);
    expect([at(29).stale, at(30).stale]).toEqual([false, true]);
    expect(at(44).reasons).toEqual([]);
    expect(at(45).reasons.map((r) => r.code)).toEqual(["unchecked-45-days"]);
  });

  test("a date in the future does not keep a page up", () => {
    expect(codes({ lastChecked: "2028-02-20" })).toEqual(["future-check"]);
  });

  test("sample projects do not go out of date", () => {
    expect(publishCheck({ ...good, sample: true, lastChecked: daysAgo(400) }, now)).toMatchObject({ reasons: [], stale: false });
  });
});
