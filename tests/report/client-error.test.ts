import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/client-error/route";
import { SITE } from "@/lib/site";

const log = vi.fn();
beforeEach(() => vi.spyOn(console, "error").mockImplementation(log));
afterEach(() => {
  vi.restoreAllMocks();
  log.mockClear();
});

let n = 0;
function send(body: unknown, { origin = new URL(SITE.url).origin, ip = `203.0.113.${++n}` } = {}) {
  return POST(
    new Request(`${SITE.url}/api/client-error`, {
      method: "POST",
      headers: { origin, "x-forwarded-for": ip, cookie: "nv=abc123" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
}
const good = { message: "TypeError: x for a@example.com", stack: "at f (/_next/a.js:1:2)", path: "/projects/y", extra: "page text" };

describe("POST /api/client-error", () => {
  it("logs a scrubbed line with message, stack and path only", async () => {
    expect((await send(good)).status).toBe(204);
    const line = log.mock.calls[0][0] as string;
    expect(JSON.parse(line)).toMatchObject({ source: "browser", route: "/projects/y", message: "TypeError: x for [email]" });
    expect(line).not.toMatch(/page text|abc123|example\.com/);
  });

  it("refuses other sites, bad bodies and big ones", async () => {
    expect((await send(good, { origin: "https://elsewhere.example" })).status).toBe(403);
    expect((await send("nope")).status).toBe(400);
    expect((await send({ message: "x" })).status).toBe(400);
    expect((await send({ ...good, message: "x".repeat(501) })).status).toBe(400);
    expect((await send({ ...good, extra: "x".repeat(10_000) })).status).toBe(413);
    expect(log).not.toHaveBeenCalled();
  });

  it("limits one address", async () => {
    const statuses = [];
    for (let i = 0; i < 25; i++) statuses.push((await send(good, { ip: "198.51.100.7" })).status);
    expect(statuses.filter((s) => s === 204)).toHaveLength(20);
    expect(statuses.at(-1)).toBe(429);
  });
});
