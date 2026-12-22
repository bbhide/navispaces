import { describe as group, expect, it } from "vitest";
import { describe, scrub } from "@/lib/report";

group("scrub", () => {
  it.each([
    "9876543210",
    "+919876543210",
    "+91 98765 43210",
    "+91-98765-43210",
    "+91 (987) 654-3210",
    "91 9876543210",
    "09876543210",
    "98-76-54-32-10",
    "987.654.3210",
    "0091 98765 43210",
    "%2B919876543210",
    "98765%2043210",
    "9876\n543210",
    "user9876543210x",
    "phone_9876543210",
    "98765_43210",
    "98765/43210",
    "98765+43210",
    "98765, 43210",
    "98765\u201343210",
    "98765 \u2014 43210",
    "98765\u201143210",
    "98765%2F43210",
  ])("removes the number in %j", (n) => {
    const out = scrub(`Failed for ${n} today`);
    expect(out).toContain("[number]");
    expect(out.replace(/\D/g, "").length).toBeLessThan(5);
  });

  it.each(["a.b+tag@example.com", "someone@mail.example.co.in", "A_B%40example.org"])("removes the email %s", (e) => {
    expect(scrub(`Key (email)=(${e}) exists`)).toBe("Key (email)=([email]) exists");
  });

  it.each([
    ["cookie: nv=abc123; s=def456", "abc123"],
    ['{"Cookie":"nv=abc123"}', "abc123"],
    ["Set-Cookie=sid=abc123; Path=/", "abc123"],
    ["Authorization: Bearer abc.def.ghi", "abc.def"],
    ["sent Bearer abcdef123456 upstream", "abcdef"],
    ["x-job-key: hunter2", "hunter2"],
    ["password=hunter2&x=1", "hunter2"],
    ['"token": "hunter2"', "hunter2"],
    ["postgres://app:hunter2@db:5432/navi", "hunter2"],
    ["postgres://app:hun/ter2@db:5432/navi", "ter2"],
    ["cannot reach postgresql://app:hun@ter2@db:5432/navi", "ter2"],
    ["host=db password=hun ter2 user=app", "ter2"],
    ["PGPASSWORD=hun&ter2", "ter2"],
    ["GET /saved?name=Asha failed", "Asha"],
    ["eyJhbGciOiJ.eyJzdWIiOiIx.sig-nature", "eyJzdWI"],
    [`hash ${"a1".repeat(32)}`, "a1a1a1"],
  ])("removes the secret in %j", (text, secret) => {
    expect(scrub(text)).not.toContain(secret);
  });

  it.each([
    "at render (/srv/app/.next/server/chunks/page.js:12:34567)",
    "at /srv/node_modules/@electric-sql/pglite/dist/index.js:1:2",
    "next@16.5.3 and react-dom@19.3.1",
    "Flat 1203 costs 8500000 rupees",
    "Cannot read properties of undefined (reading 'cookies')",
  ])("leaves %j readable", (text) => {
    expect(scrub(text)).toBe(text);
  });

  it("is quick on a long hostile string", () => {
    const start = Date.now();
    for (const s of ["a".repeat(1e6), "1 ".repeat(5e5), "1".repeat(1e6), "a@a.".repeat(3e5), "/a?".repeat(3e5), "//a:".repeat(3e5)]) scrub(s);
    expect(Date.now() - start).toBeLessThan(3000);
  });
});

group("describe", () => {
  it("keeps name, message, stack, digest and the path without its query", () => {
    const error = Object.assign(new TypeError("no row for 9876543210"), { digest: "2847593201", detail: "Asha", body: "secret" });
    const line = describe(error, { source: "server", route: "/projects/x?phone=9876543210", method: "GET" });
    expect(line).toMatchObject({ name: "TypeError", message: "no row for [number]", digest: "2847593201", route: "/projects/x" });
    expect(JSON.stringify(line)).not.toMatch(/Asha|secret|9876543210/);
  });

  it("takes a thrown string, and names the release", () => {
    process.env.RELEASE_COMMIT = "abc1234";
    expect(describe("call +91 98765 43210", { source: "server" })).toMatchObject({ message: "call [number]", release: "abc1234" });
    delete process.env.RELEASE_COMMIT;
  });
});
