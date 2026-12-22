import { expect, test } from "vitest";
import { normalisePhone } from "@/lib/session";

test.each(["9000000001", "90000 00001", "+91 90000 00001", "+91-90000-00001", "919000000001", "09000000001", " (90000) 00001 "])(
  "%j is read as the same ten digits",
  (typed) => {
    expect(normalisePhone(typed)).toBe("9000000001");
  },
);

test("a number that itself starts with 91 is left whole", () => {
  expect(normalisePhone("9100000001")).toBe("9100000001");
});

test.each(["", "abc", "900000000", "90000000011", "5000000001", "00000000001", "929000000001", "+1 415 555 0100"])(
  "%j is refused",
  (typed) => {
    expect(normalisePhone(typed)).toBeNull();
  },
);

test("a missing value is refused, not thrown on", () => {
  expect(normalisePhone(undefined as unknown as string)).toBeNull();
  expect(normalisePhone(null as unknown as string)).toBeNull();
});
