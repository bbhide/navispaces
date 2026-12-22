import { describe, expect, test } from "vitest";
import { allInCost, emi, grossYield, hasCosts, RATES } from "@/lib/cost";

const project = {
  status: "under-construction" as const,
  floorRise: 50,
  floorRiseFrom: 5,
  parking: 400000,
  otherCharges: 150000,
};
const flat = { carpet: 700, price: 8000000 };
const plain = { floor: 1, parking: false, woman: false };
const line = (c: ReturnType<typeof allInCost>, label: string) => c.lines.find((l) => l.label === label)!.amount;

describe("allInCost", () => {
  test("adds duty, registration, GST and other charges to the base price", () => {
    const c = allInCost(project, flat, plain);
    expect(c.agreement).toBe(8000000);
    expect(line(c, "Stamp duty")).toBeCloseTo(560000);
    expect(line(c, "Registration")).toBe(30000);
    expect(line(c, "GST")).toBeCloseTo(400000);
    expect(c.total).toBeCloseTo(8000000 + 560000 + 30000 + 400000 + 150000);
    expect(c.extra).toBeCloseTo(c.total - 8000000);
    expect(c.total).toBeCloseTo(c.lines.reduce((s, l) => s + l.amount, 0));
  });

  test("floor rise starts on the named floor and counts it", () => {
    const rise = (floor: number) => line(allInCost(project, flat, { ...plain, floor }), "Floor rise");
    expect(rise(4)).toBe(0);
    expect(rise(5)).toBe(50 * 700);
    expect(rise(10)).toBe(6 * 50 * 700);
  });

  test("floor rise and parking are part of the agreement value that duty is charged on", () => {
    const c = allInCost(project, flat, { floor: 5, parking: true, woman: false });
    expect(c.agreement).toBe(8000000 + 35000 + 400000);
    expect(line(c, "Stamp duty")).toBeCloseTo(c.agreement * RATES.stampDuty);
  });

  test("a woman buyer pays one point less stamp duty", () => {
    const c = allInCost(project, flat, { ...plain, woman: true });
    expect(line(c, "Stamp duty")).toBeCloseTo(480000);
  });

  test("registration is 1% until the cap", () => {
    expect(line(allInCost(project, { ...flat, price: 2500000 }, plain), "Registration")).toBeCloseTo(25000);
    expect(line(allInCost(project, { ...flat, price: 3000000 }, plain), "Registration")).toBeCloseTo(30000);
    expect(line(allInCost(project, { ...flat, price: 3000001 }, plain), "Registration")).toBe(30000);
  });

  test("GST is 1% only when both price and carpet are within the affordable limits", () => {
    const gst = (price: number, carpet: number) => line(allInCost(project, { price, carpet }, plain), "GST");
    expect(gst(4500000, 646)).toBeCloseTo(45000);
    expect(gst(4500001, 646)).toBeCloseTo(4500001 * 0.05);
    expect(gst(4500000, 647)).toBeCloseTo(225000);
  });

  test("parking can push a flat over the affordable limit", () => {
    const c = allInCost(project, { price: 4400000, carpet: 600 }, { ...plain, parking: true });
    expect(line(c, "GST")).toBeCloseTo(4800000 * 0.05);
  });

  test("no GST on a ready flat, but a new launch pays it", () => {
    expect(line(allInCost({ ...project, status: "ready" }, flat, plain), "GST")).toBe(0);
    expect(line(allInCost({ ...project, status: "new-launch" }, flat, plain), "GST")).toBeCloseTo(400000);
  });
});

describe("emi", () => {
  test("matches the standard reducing-balance figure", () => {
    expect(emi(5000000, 8.5, 20)).toBeCloseTo(43391.16, 1);
  });
  test("a zero rate is the principal split evenly", () => {
    expect(emi(1200000, 0, 10)).toBe(10000);
  });
  test("the payments clear the loan exactly", () => {
    const pay = emi(1000000, 9, 5);
    let left = 1000000;
    for (let i = 0; i < 60; i++) left = left * (1 + 9 / 1200) - pay;
    expect(left).toBeCloseTo(0, 3);
  });
});

test("grossYield is a year's rent as a percentage of cost", () => {
  expect(grossYield(25000, 10000000)).toBeCloseTo(3);
  expect(grossYield(0, 10000000)).toBe(0);
});

test("with no floor there is no floor rise line, whatever floor the rise starts from", () => {
  const c = allInCost({ ...project, floorRiseFrom: 0 }, flat, { ...plain, floor: null });
  expect(c.lines.map((l) => l.label)).not.toContain("Floor rise");
  expect(c.agreement).toBe(flat.price);
});

test("no total while a charge is not known; a charge of 0 is known", () => {
  const p = { tier: "full" as const, configs: [{ bhk: 2, rent: 0, ...flat }], floorRise: 0, parking: 0, otherCharges: 0, maintenancePerSqft: 0 };
  expect(hasCosts(p)).toBe(true);
  for (const k of ["floorRise", "parking", "otherCharges", "maintenancePerSqft"]) expect(hasCosts({ ...p, [k]: null })).toBe(false);
  expect(hasCosts({ ...p, tier: "register" })).toBe(false);
});
