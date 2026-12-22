import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import projects from "../../data/projects.json";
import { allInCost, type Charges } from "../../lib/cost";
import { rupees } from "../../lib/format";
import { allGuides, parseGuide, publishedGuides, visibleGuides } from "../../lib/guides";
import type { Project } from "../../lib/types";

const text = (extra: string, date = "2026-01-02") =>
  `---\ntitle: "A: title"\ndescription: D\nauthor: A\ndate: ${date}\nupdated: 2026-01-03\nsources:\n  - [One](/a)\n  - Two\n${extra}---\n\nBody.\n`;

const dir = mkdtempSync(join(tmpdir(), "guides-"));
writeFileSync(join(dir, "live.md"), text("draft: false\n"));
writeFileSync(join(dir, "hidden.md"), text("draft: true\n", "2026-02-01"));
writeFileSync(join(dir, "unmarked.md"), text(""));
afterAll(() => rmSync(dir, { recursive: true }));

describe("front matter", () => {
  it("reads fields, lists and the body", () => {
    expect(parseGuide("x", text("draft: false\n").replace(/\n/g, "\r\n"))).toEqual({
      slug: "x",
      title: "A: title",
      description: "D",
      author: "A",
      date: "2026-01-02",
      updated: "2026-01-03",
      sources: ["[One](/a)", "Two"],
      draft: false,
      body: "Body.",
    });
  });
  it("refuses a guide with something missing", () => {
    expect(() => parseGuide("x", "no front matter")).toThrow();
    expect(() => parseGuide("x", text("").replace("author: A\n", ""))).toThrow(/author/);
    expect(() => parseGuide("x", text("").replace("2026-01-02", "soon"))).toThrow(/date/);
  });
});

describe("drafts", () => {
  it("are left out of the published list, also when the draft line is missing", () => {
    expect(publishedGuides(dir).map((g) => g.slug)).toEqual(["live"]);
  });
  it("have no address in production, and one in development", () => {
    expect(visibleGuides(dir, true).map((g) => g.slug)).toEqual(["live"]);
    expect(visibleGuides(dir, false)).toHaveLength(3);
  });
});

describe("the guides in the repository", () => {
  it("quote the figures the calculator gives", () => {
    const p = (projects as (Project & Charges)[]).find((x) => x.slug === "sahyadri-greens-panvel")!;
    const cfg = p.configs.find((c) => c.carpet === 628)!;
    const [std, woman] = [false, true].map((w) => allInCost(p, cfg, { floor: 8, parking: true, woman: w }));
    const [costGuide, dutyGuide] = ["what-all-in-cost-includes", "stamp-duty-and-registration"].map(
      (slug) => allGuides().find((g) => g.slug === slug)!.body,
    );
    for (const n of [...std.lines.map((l) => l.amount), std.total, std.extra]) expect(costGuide).toContain(rupees(n));
    const duty = (c: typeof std) => c.lines.find((l) => l.label === "Stamp duty")!.amount;
    for (const n of [std.agreement, duty(std), duty(woman), duty(std) - duty(woman)]) expect(dutyGuide).toContain(rupees(n));
  });
});
