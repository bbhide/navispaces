import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { readingTime, toolUse } from "@/components/Tracker";
import { track } from "@/lib/track";

vi.mock("@/lib/track", () => ({ track: vi.fn() }));

/** Just enough of a page: the two functions need events, visibility and closest(). */
class El {
  constructor(private tool?: string, private dot = false) {}
  matches() { return this.dot; }
  closest() { return this.tool ? { dataset: { tool: this.tool } } : null; }
}
let doc: EventTarget & { visibilityState: string };
let win: EventTarget;
const sent = () => vi.mocked(track).mock.calls;
const seconds = () => sent().map((c) => (c[2] as { seconds: number }).seconds);
const show = (state: string) => { doc.visibilityState = state; doc.dispatchEvent(new Event("visibilitychange")); };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "performance"] });
  doc = Object.assign(new EventTarget(), { visibilityState: "visible" });
  win = new EventTarget();
  vi.stubGlobal("document", doc);
  vi.stubGlobal("window", win);
  vi.stubGlobal("Element", El);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.mocked(track).mockClear(); });

test("reading is sent every 30 seconds and stops after a minute with no sign of the buyer", () => {
  const stop = readingTime("a");
  vi.advanceTimersByTime(300_000);
  expect(seconds()).toEqual([30, 30]);
  win.dispatchEvent(new Event("scroll"));
  vi.advanceTimersByTime(10_000);
  stop();
  expect(seconds()).toEqual([30, 30, 10]);
  vi.advanceTimersByTime(60_000);
  expect(sent()).toHaveLength(3);
});

test("time in the background is not counted, and leaving sends what is left", () => {
  readingTime("a");
  vi.advanceTimersByTime(12_000);
  show("hidden");
  vi.advanceTimersByTime(600_000);
  expect(seconds()).toEqual([12]);
  show("visible");
  vi.advanceTimersByTime(3_000);
  win.dispatchEvent(new Event("pagehide"));
  expect(seconds()).toEqual([12]); // three seconds is a glance
});

test("a tool is sent once; passing the mouse over counts only on a point of the chart", () => {
  const stop = toolUse("a");
  const fire = (type: string, el: El) => {
    const e = new Event(type);
    Object.defineProperty(e, "target", { value: el });
    doc.dispatchEvent(e);
  };
  fire("pointerover", new El("calculator"));
  fire("click", new El());
  expect(sent()).toEqual([]);
  fire("input", new El("calculator"));
  fire("click", new El("calculator"));
  fire("pointerover", new El("price_history", true));
  stop();
  fire("click", new El("map"));
  expect(sent()).toEqual([["tool", "a", { tool: "calculator" }], ["tool", "a", { tool: "price_history" }]]);
});
