import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test } from "vitest";

const root = process.cwd();

test.each([
  ["import-rera.mjs", [path.join(root, "integrations/rera-inspector/fixture")]],
  ["staff.mjs", ["list"]],
  ["retention.mjs", []],
])("%s refuses in production when no database is named, and writes nothing", (script, args) => {
  const cwd = mkdtempSync(path.join(tmpdir(), "no-db-"));
  // An empty setting is as good as none.
  const env = { PATH: process.env.PATH, NODE_ENV: "production", DATABASE_URL: "", DATA_DIR: "" } as unknown as NodeJS.ProcessEnv;
  const r = spawnSync(process.execPath, ["--experimental-strip-types", path.join(root, "scripts", script), ...args], { cwd, env, encoding: "utf8" });
  expect(r.status).toBe(1);
  expect(r.stderr).toContain("neither DATABASE_URL nor DATA_DIR is set");
  expect(readdirSync(cwd)).toEqual([]);
});
