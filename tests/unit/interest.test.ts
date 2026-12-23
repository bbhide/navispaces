import { describe, expect, test } from "vitest";
import { timelineLines } from "@/components/desk/words";
import { interestByProject, readTime, type Activity } from "@/lib/interest";
import { MOST_POINTS, scoreLead, WEIGHTS } from "@/lib/score";

const at = (day: number, minute = 0) => `2026-12-0${day}T10:${String(minute).padStart(2, "0")}:00.000Z`;
const ev = (type: string, slug: string | null = "a", meta: Activity["meta"] = null, when = at(1)): Activity => ({ type, slug, meta, at: when });
const read = (seconds: number, slug = "a") => ev("dwell", slug, { seconds });
const used = (tool: string, slug = "a") => ev("tool", slug, { tool });
const level = (...events: Activity[]) => interestByProject(events)[0].level;

describe("interestByProject", () => {
  test("High", () => {
    expect(level(ev("callback"))).toBe("High");
    expect(level(ev("cost_sheet"))).toBe("High");
    expect(level(read(300), used("map"), used("calculator"))).toBe("High");
    expect(level(ev("project_view"), ev("project_view", "a", null, at(2)), ev("project_view", "a", null, at(3)))).toBe("High");
  });
  test("Medium", () => {
    expect(level(read(300), used("map"), used("map"))).toBe("Medium"); // one tool twice is one tool
    expect(level(read(299), used("map"), used("calculator"))).toBe("Medium");
    expect(level(read(120))).toBe("Medium");
    expect(level(ev("save"))).toBe("Medium");
    expect(level(ev("project_view"), ev("project_view", "a", null, at(2)))).toBe("Medium");
  });
  test("Low", () => {
    expect(level(ev("project_view"), read(119), used("map"))).toBe("Low");
  });
  test("adds up each project apart, most interested first", () => {
    const out = interestByProject([
      ev("project_view", "b"), read(60, "b"),
      ev("project_view"), read(200), read(130, "a"), used("map"), used("map"), used("pictures"), ev("project_view", "a", null, at(2)),
      ev("search", null), used("nonsense", "b"),
    ]);
    expect(out).toEqual([
      { slug: "a", level: "High", visits: 2, days: 2, seconds: 330, tools: [{ tool: "map", count: 2 }, { tool: "pictures", count: 1 }], saved: false, costSheet: false, callback: false, lastSeen: at(2) },
      { slug: "b", level: "Low", visits: 1, days: 1, seconds: 60, tools: [], saved: false, costSheet: false, callback: false, lastSeen: at(1) },
    ]);
  });
});

describe("score", () => {
  const names = new Map([["a", "Karnala Heights"]]);
  test("gives a reason for reading and for tools", () => {
    expect(scoreLead([read(420), used("map"), used("calculator"), used("pictures"), used("map")], names)).toEqual({
      score: 9,
      reasons: [{ label: "Read Karnala Heights for 7 minutes", points: 3 }, { label: "Used 3 tools", points: 6 }],
    });
    expect(scoreLead([read(420), read(120, "b")], names).reasons[0].label).toBe("Read 2 projects for 9 minutes, mostly Karnala Heights");
    expect(scoreLead([read(119)], names).reasons).toEqual([]);
  });
  test("any amount of both stays below asking to be contacted", () => {
    const tools = ["calculator", "building", "map", "price_history", "pictures", "nearby", "rera", "walkthrough"].map((t) => used(t));
    const { score } = scoreLead([read(36_000), ...tools], names);
    expect(score).toBe(MOST_POINTS.reading + MOST_POINTS.tools);
    expect(score).toBeLessThan(WEIGHTS.callback);
  });
});

test("the timeline puts tools used in a row on one line", () => {
  const line = (e: Activity) => ({ ...e, project: "Karnala Heights", meta: e.meta ?? null });
  const lines = timelineLines([read(240), used("map"), used("pictures"), used("calculator"), ev("project_view"), used("map")].map(line));
  expect(lines.map((l) => l.text)).toEqual([
    "Read Karnala Heights for 4 minutes",
    "Used the project map, pictures and cost calculator on Karnala Heights",
    "Opened Karnala Heights",
    "Used the project map on Karnala Heights",
  ]);
});

test("reading time in words", () => {
  expect([59, 60, 89, 420].map(readTime)).toEqual(["under a minute", "1 minute", "1 minute", "7 minutes"]);
});
