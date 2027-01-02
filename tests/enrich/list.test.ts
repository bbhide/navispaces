import { expect, test } from "vitest";
import { workList } from "@/lib/enrich/list";
import type { PhaseFacts } from "@/lib/import/extract";
import { fixture } from "../import/extract-folder";

const rows = fixture().phases as unknown as PhaseFacts[];

test("lists what is in scope, biggest first, then newest registered", () => {
  const list = workList(rows, "2026-12-23");
  const numbers = list.flatMap((p) => p.registration_nos);
  expect(numbers).toContain("P99900000003");
  expect(numbers).not.toContain("P99900000009"); // lapsed
  for (let i = 1; i < list.length; i++) {
    const [a, b] = [list[i - 1], list[i]];
    expect(a.units > b.units || (a.units === b.units && (a.registration_date ?? "") >= (b.registration_date ?? ""))).toBe(true);
  }
});
