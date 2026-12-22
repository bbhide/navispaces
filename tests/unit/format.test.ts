import { expect, test } from "vitest";
import { bhkList, flatsText, indiaDay } from "@/lib/format";

test("a studio is never 0 BHK", () => {
  expect([[0], [0, 1], [1, 2, 3], []].map(flatsText)).toEqual(["studio", "studio and 1 BHK", "1, 2 and 3 BHK", ""]);
  expect([[0], [0, 1], [2]].map(bhkList)).toEqual(["Studio", "Studio and 1 BHK", "2 BHK"]);
});

test("the day in India changes at 18:30 UTC", () => {
  expect(indiaDay(new Date("2026-12-31T18:29:59Z"))).toBe("2026-12-31");
  expect(indiaDay(new Date("2026-12-31T18:30:00Z"))).toBe("2027-01-01");
});
