import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { TTL_MS, cached, clearCached } from "@/lib/nodes";

beforeEach(() => {
  clearCached();
  vi.useFakeTimers({ toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const later = () => vi.setSystemTime(Date.now() + TTL_MS);
const settle = () => new Promise((r) => setTimeout(r));

test("after a minute the old copy is served while one refresh runs", async () => {
  let done!: (v: string) => void;
  const load = vi.fn(() => Promise.resolve("one"));
  expect(await cached("k", load)).toBe("one");
  load.mockImplementation(() => new Promise<string>((r) => (done = r)));
  later();
  expect(await cached("k", load)).toBe("one");
  expect(await cached("k", load)).toBe("one");
  expect(load).toHaveBeenCalledTimes(2);
  done("two");
  await settle();
  expect(await cached("k", load)).toBe("two");
  expect(load).toHaveBeenCalledTimes(2);
});

test("a failed refresh keeps the copy, logs once and waits a minute to try again", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const load = vi.fn(() => Promise.resolve("one"));
  await cached("k", load);
  load.mockImplementation(() => Promise.reject(new Error("down")));
  later();
  await cached("k", load);
  await settle();
  expect(await cached("k", load)).toBe("one");
  expect(load).toHaveBeenCalledTimes(2);
  expect(log).toHaveBeenCalledTimes(1);
});

test("a failed first load is not kept", async () => {
  await expect(cached("k", () => Promise.reject(new Error("down")))).rejects.toThrow("down");
  expect(await cached("k", () => Promise.resolve("one"))).toBe("one");
});

test("clearing is immediate, and a refresh already running cannot bring the old data back", async () => {
  let done!: (v: string) => void;
  await cached("k", () => Promise.resolve("one"));
  later();
  await cached("k", () => new Promise<string>((r) => (done = r)));
  clearCached();
  expect(await cached("k", () => Promise.resolve("new"))).toBe("new");
  done("stale");
  await settle();
  expect(await cached("k", () => Promise.resolve("x"))).toBe("new");
});
