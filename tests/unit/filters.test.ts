import { describe, expect, test } from "vitest";
import { applyFilters, matchesName, NO_FILTER, PAGE_FILTERS, priceRange, stateFor } from "@/lib/filters";
import type { Card } from "@/lib/types";

const card = (over: Partial<Card>): Card => ({
  slug: "a",
  name: "Northbay Heights",
  developer: "Sai Krupa Homes",
  node: "panvel",
  nodeName: "Panvel",
  tier: "full",
  lat: 19,
  lon: 73,
  status: "ready",
  possession: "2025-01",
  towers: 1,
  floors: 10,
  bhks: [1, 2],
  priceMin: 6000000,
  priceMax: 9000000,
  ratePerSqft: 9000,
  station: null,
  lastChecked: "2026-12-01",
  ...over,
});
const cards = [
  card({}),
  card({ slug: "b", name: "Café Greens", developer: "Other", node: "ulwe", status: "new-launch", bhks: [3], priceMin: 10000000, priceMax: 20000000 }),
  card({ slug: "c", name: "Setu", developer: "Other", node: "ulwe", status: "under-construction", bhks: [2], priceMin: 7500000, priceMax: 8000000 }),
];
const slugs = (list: Card[]) => list.map((c) => c.slug);

describe("applyFilters", () => {
  test("no filter keeps everything", () => {
    expect(slugs(applyFilters(cards, NO_FILTER))).toEqual(["a", "b", "c"]);
  });
  test("each filter narrows, and together they all must hold", () => {
    expect(slugs(applyFilters(cards, { ...NO_FILTER, node: "ulwe" }))).toEqual(["b", "c"]);
    expect(slugs(applyFilters(cards, { ...NO_FILTER, bhk: 2 }))).toEqual(["a", "c"]);
    expect(slugs(applyFilters(cards, { ...NO_FILTER, status: "new-launch" }))).toEqual(["b"]);
    expect(slugs(applyFilters(cards, { ...NO_FILTER, node: "ulwe", bhk: 2, q: "setu" }))).toEqual(["c"]);
    expect(applyFilters(cards, { ...NO_FILTER, node: "panvel", bhk: 3 })).toEqual([]);
  });
  test("a budget includes projects that start exactly at it", () => {
    expect(slugs(applyFilters(cards, { ...NO_FILTER, budget: 7500000 }))).toEqual(["a", "c"]);
    expect(slugs(applyFilters(cards, { ...NO_FILTER, budget: 7499999 }))).toEqual(["a"]);
  });
});

describe("matchesName", () => {
  const c = cards[0];
  test.each(["", "   ", "north bay", "NORTHBAY", "sai-krupa", "heights krupa"])("%j matches", (text) => {
    expect(matchesName(c, text)).toBe(true);
  });
  test("every word must match", () => {
    expect(matchesName(c, "northbay towers")).toBe(false);
  });
});

test("every published filter page shows the same projects as the map state it opens", () => {
  for (const [key, f] of Object.entries(PAGE_FILTERS)) {
    expect(slugs(applyFilters(cards, stateFor("all", key))), key).toEqual(slugs(cards.filter(f.test)));
  }
});

test("stateFor keeps the node, ignores an unknown filter and never changes NO_FILTER", () => {
  expect(stateFor("ulwe")).toEqual({ ...NO_FILTER, node: "ulwe" });
  expect(stateFor("ulwe", "nonsense")).toEqual({ ...NO_FILTER, node: "ulwe" });
  stateFor("ulwe", "3-bhk");
  expect(NO_FILTER).toEqual({ node: "all", bhk: 0, budget: 0, status: "any", q: "" });
});

test("priceRange spans the cheapest and the dearest", () => {
  expect(priceRange(cards)).toBe("₹60 L to ₹2 Cr");
  expect(priceRange([])).toBe("");
});
