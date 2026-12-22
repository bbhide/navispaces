import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ALERTS, reportError, resetAlerts } from "@/lib/report";

const fetch = vi.fn(async () => new Response(null));
const log = vi.fn();

beforeEach(() => {
  resetAlerts();
  vi.useFakeTimers();
  vi.stubGlobal("fetch", fetch);
  vi.spyOn(console, "error").mockImplementation(log);
  vi.stubEnv("ALERT_WEBHOOK", "https://hooks.example.test/x");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  fetch.mockClear();
  log.mockClear();
});

const report = (message: string) => reportError(new Error(message), { source: "server", route: "/x" });

describe("reportError", () => {
  it("writes one JSON line and posts a scrubbed summary", async () => {
    await report("bad 9876543210");
    expect(log).toHaveBeenCalledTimes(1);
    expect(JSON.parse(log.mock.calls[0][0])).toMatchObject({ level: "error", message: "bad [number]", route: "/x" });
    const [, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(String(init.body)).toContain("bad [number]");
    expect(String(init.body)).not.toContain("9876543210");
  });

  it("posts one fault once in ten minutes, but logs every time", async () => {
    await report("row 1 failed");
    await report("row 2 failed");
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(ALERTS.repeatMinutes * 60_000);
    await report("row 3 failed");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("stops at the hourly ceiling", async () => {
    for (let i = 0; i < ALERTS.perHour.server + 5; i++) await report(`fault ${"x".repeat(i)}`);
    expect(fetch).toHaveBeenCalledTimes(ALERTS.perHour.server);
  });

  it("gives browsers a small share of their own, and never passes on what they wrote", async () => {
    const from = (route: string, message = "Click https://evil.example now") => reportError({ name: "BrowserError", message }, { source: "browser", route });
    for (let i = 0; i < 30; i++) await from(`/projects/p${i}`);
    expect(fetch).toHaveBeenCalledTimes(3);
    await report("the database is down");
    expect(fetch).toHaveBeenCalledTimes(4);
    const texts = () => fetch.mock.calls.map((c) => JSON.parse(String((c as unknown as [string, RequestInit])[1].body)).text as string);
    expect(texts()[0]).toContain("BrowserError at /projects/p0. 1 since the last alert");
    expect(texts()[3]).toContain("the database is down");
    vi.advanceTimersByTime(3_600_000);
    await from("/Everyone reset your password at evil.example");
    expect(texts()[4]).toContain("BrowserError at an unusual address. 28 since");
    expect(texts().join()).not.toMatch(/evil|Click|Everyone/);
    expect(log.mock.calls.flat().join()).toContain("Click");
  });

  it("posts nothing without a webhook", async () => {
    vi.stubEnv("ALERT_WEBHOOK", "");
    await report("quiet");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("does not throw, or print the webhook address, when the post fails", async () => {
    fetch.mockRejectedValueOnce(new TypeError("cannot reach https://hooks.example.test/x"));
    await expect(report("boom")).resolves.toBeUndefined();
    expect(log.mock.calls[1][0]).not.toContain("hooks.example");
  });
});
