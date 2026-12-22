import { describe, expect, test } from "vitest";
import { CONTACT_WINDOW_DAYS, contactWindow, scoreLead, WEIGHTS, type ScoredEvent } from "@/lib/score";

const ev = (type: string, slug: string | null = null, at = "2026-12-01T10:00:00.000Z"): ScoredEvent => ({ type, slug, at });

describe("scoreLead", () => {
  test("nothing done, nothing scored", () => {
    expect(scoreLead([])).toEqual({ score: 0, reasons: [] });
    expect(scoreLead([ev("project_view", "a"), ev("login")]).score).toBe(0);
  });
  test("an action counts once however often it is repeated", () => {
    expect(scoreLead([ev("callback"), ev("callback")]).score).toBe(WEIGHTS.callback);
  });
  test("a long view counts once per project, and not without a project", () => {
    const r = scoreLead([ev("long_view", "a"), ev("long_view", "a"), ev("long_view", "b"), ev("long_view")]);
    expect(r.score).toBe(2 * WEIGHTS.long_view);
    expect(r.reasons[0].label).toContain("2 projects");
  });
  test("coming back on another day adds points", () => {
    const r = scoreLead([ev("project_view", "a"), ev("project_view", "a", "2026-12-03T10:00:00.000Z")]);
    expect(r.score).toBe(WEIGHTS.return_visit);
  });
  test("days are India's: 23:00 and 01:00 there are two, though one day in UTC", () => {
    expect(scoreLead([ev("login", null, "2026-12-01T17:30:00.000Z"), ev("login", null, "2026-12-01T19:30:00.000Z")]).score).toBe(WEIGHTS.return_visit);
    expect(scoreLead([ev("login", null, "2026-12-01T19:30:00.000Z"), ev("login", null, "2026-12-02T10:00:00.000Z")]).score).toBe(0);
  });
  test("the score is the sum of the reasons given", () => {
    const r = scoreLead([ev("callback"), ev("cost_sheet", "a"), ev("investor_view"), ev("compare"), ev("long_view", "a")]);
    expect(r.reasons).toHaveLength(5);
    expect(r.score).toBe(r.reasons.reduce((s, x) => s + x.points, 0));
  });
});

describe("contactWindow", () => {
  const now = Date.parse("2026-12-10T00:00:00Z");
  const ago = (days: number) => new Date(now - days * 864e5).toISOString();
  test("shut without an enquiry", () => {
    expect(contactWindow(null, now)).toEqual({ open: false, daysLeft: 0 });
  });
  test("open from the enquiry until the last moment of the window", () => {
    expect(contactWindow(ago(0), now)).toEqual({ open: true, daysLeft: CONTACT_WINDOW_DAYS });
    expect(contactWindow(ago(CONTACT_WINDOW_DAYS - 0.01), now)).toEqual({ open: true, daysLeft: 1 });
    expect(contactWindow(ago(CONTACT_WINDOW_DAYS), now)).toEqual({ open: false, daysLeft: 0 });
    expect(contactWindow(ago(30), now)).toEqual({ open: false, daysLeft: 0 });
  });
});
