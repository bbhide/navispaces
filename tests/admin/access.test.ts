import { readdirSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { q } from "@/lib/db";
import { call, freshDb } from "../helpers";
import { send, signIn } from "./helpers";

const root = path.join(process.cwd(), "app/api/admin");
// Read from the folder, so a route added later is checked too. The other two folders have their own tests.
const files = (readdirSync(root, { recursive: true }) as string[]).filter((f) => f.endsWith("route.ts") && !/^(imports|review)\//.test(f)).sort();

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];
async function handlers() {
  const out: { name: string; method: string; run: Parameters<typeof call>[0]; adminOnly: boolean }[] = [];
  for (const f of files) {
    const mod = await import(path.join(root, f));
    for (const method of METHODS) if (mod[method]) out.push({ name: `${method} ${f}`, method, run: mod[method], adminOnly: f.startsWith("staff/") });
  }
  return out;
}
const PARAMS = { slug: "nothing-here", id: "999999" };

beforeEach(freshDb);
afterEach(() => vi.unstubAllEnvs());

test("every route refuses strangers, sales staff, and people switched off", async () => {
  const all = await handlers();
  expect(all.length).toBeGreaterThanOrEqual(20);
  for (const h of all) expect([h.name, (await send(h.run, { method: h.method, params: PARAMS })).status]).toEqual([h.name, 401]);
  await signIn("sales");
  for (const h of all) expect([h.name, (await send(h.run, { method: h.method, params: PARAMS })).status]).toEqual([h.name, 403]);
  await signIn("data");
  for (const h of all) expect([h.name, (await send(h.run, { method: h.method, params: PARAMS })).status === 403]).toEqual([h.name, h.adminOnly]);
  await q("update staff set active = false");
  for (const h of all) expect([h.name, (await send(h.run, { method: h.method, params: PARAMS })).status]).toEqual([h.name, 403]);
});

test("a change must come from our own pages", async () => {
  await signIn("admin");
  for (const h of (await handlers()).filter((x) => x.method !== "GET"))
    expect([h.name, (await call(h.run, { method: h.method, params: PARAMS, headers: { origin: "https://elsewhere.example" } })).status]).toEqual([h.name, 403]);
});
