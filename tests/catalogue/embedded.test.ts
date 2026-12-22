import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { register } from "@/instrumentation";
import { allPlaces, allProjects, invalidateCatalogue } from "@/lib/catalog";
import { closeDb, q } from "@/lib/db";
import { freshDb } from "../helpers";

// What a production server does when DATABASE_URL is lost. The empty test database stands in for the embedded one.
beforeEach(async () => {
  await freshDb();
  invalidateCatalogue();
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await closeDb();
});

test("production refuses to start on the built-in database unless told to", async () => {
  vi.stubEnv("NEXT_RUNTIME", "nodejs");
  await expect(register()).resolves.toBeUndefined();
  vi.stubEnv("NODE_ENV", "production");
  await expect(register()).rejects.toThrow(/DATABASE_URL is not set/);
  vi.stubEnv("ALLOW_EMBEDDED_DB", "1");
  await expect(register()).resolves.toBeUndefined();
  vi.stubEnv("ALLOW_EMBEDDED_DB", "");
  vi.stubEnv("DATABASE_URL", "postgres://x");
  await expect(register()).resolves.toBeUndefined();
});

test.skipIf(process.env.TEST_DATABASE_URL)("and to open it, except in a build", async () => {
  await closeDb();
  vi.stubEnv("NODE_ENV", "production");
  await expect(q("select 1")).rejects.toThrow(/DATABASE_URL is not set/);
  vi.stubEnv("NEXT_PHASE", "phase-production-build");
  await expect(q("select 1")).resolves.toHaveLength(1);
});

test("the invented projects load by themselves in production only when asked for", async () => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("ALLOW_EMBEDDED_DB", "1");
  expect(await allProjects()).toEqual([]);
  expect((await allPlaces()).length).toBeGreaterThan(0); // these are real
  expect(await q("select id from projects")).toEqual([]);
  vi.stubEnv("ALLOW_SAMPLE", "1");
  invalidateCatalogue();
  expect((await allProjects()).length).toBeGreaterThan(0);
});
