import { beforeEach, expect, test } from "vitest";
import { q } from "@/lib/db";
import { inBoundary } from "@/lib/geo";
import { clearCached, nodeForPoint } from "@/lib/nodes";
import type { Boundary } from "@/lib/types";

const box = (x0: number, y0: number, x1: number, y1: number) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
const at = (lon: number, lat: number) => ({ lat, lon });

beforeEach(clearCached);

test("polygon, with a hole", () => {
  const b: Boundary = { type: "Polygon", coordinates: [box(0, 0, 10, 10), box(4, 4, 6, 6)] };
  expect(inBoundary(at(1, 1), b)).toBe(true);
  expect(inBoundary(at(5, 5), b)).toBe(false);
  expect(inBoundary(at(11, 5), b)).toBe(false);
  expect(inBoundary(at(-1, 5), b)).toBe(false);
});

test("a dent in the outline is outside", () => {
  const b: Boundary = { type: "Polygon", coordinates: [[[0, 0], [10, 0], [10, 10], [5, 2], [0, 10], [0, 0]]] };
  expect(inBoundary(at(5, 5), b)).toBe(false);
  expect(inBoundary(at(1, 5), b)).toBe(true);
});

test("several polygons", () => {
  const b: Boundary = { type: "MultiPolygon", coordinates: [[box(0, 0, 1, 1)], [box(5, 5, 6, 6)]] };
  expect(inBoundary(at(5.5, 5.5), b)).toBe(true);
  expect(inBoundary(at(3, 3), b)).toBe(false);
});

test("nodeForPoint finds the node whose boundary holds the point, and does not guess", async () => {
  await q("update nodes set boundary = null");
  expect(await nodeForPoint(at(73.114, 18.9945))).toBeNull(); // Panvel's own centre, but no boundary on file
  await q("update nodes set boundary = $1, boundary_status = 'confirmed' where slug = 'panvel'", [JSON.stringify({ type: "Polygon", coordinates: [box(73.1, 18.9, 73.2, 19.1)] })]);
  clearCached();
  expect((await nodeForPoint(at(73.114, 18.9945)))?.slug).toBe("panvel");
  expect(await nodeForPoint(at(73, 18.9945))).toBeNull();
});
