import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test } from "vitest";
import { assertThrowaway, throwawayEnv } from "@/scripts/throwaway-env.mjs";

const dir = mkdtempSync(path.join(tmpdir(), "env-"));
writeFileSync(path.join(dir, ".env.local"), "DATABASE_URL=postgres://real\nALERT_WEBHOOK=https://real.example\nexport SOME_NEW_KEY=real\n");
const base = { PATH: process.env.PATH, HOME: "/home/x", DATABASE_URL: "postgres://shell", R2_BUCKET: "real", NODE_ENV: "test" } as unknown as NodeJS.ProcessEnv;
const own = { DATA_DIR: "/tmp/throwaway" };

test("settings from the shell and from .env files are made empty, which Next leaves alone", () => {
  const env = throwawayEnv(own, { base, dir });
  expect(env).toMatchObject({ ...own, PATH: base.PATH, HOME: "/home/x", DATABASE_URL: "", ALERT_WEBHOOK: "", R2_BUCKET: "", SOME_NEW_KEY: "" });
  expect(env).not.toHaveProperty("NODE_ENV");
  for (const dev of [true, false]) expect(() => assertThrowaway(env, own.DATA_DIR, { dev, dir })).not.toThrow();
});

test("a server that would use any other database is not started", () => {
  const { DATABASE_URL, ...unset } = throwawayEnv(own, { base, dir });
  expect(DATABASE_URL).toBe("");
  expect(() => assertThrowaway(unset, own.DATA_DIR, { dir })).toThrow(/^Stopped: (?!.*real)/);
  expect(() => assertThrowaway({ ...unset, DATABASE_URL: "" }, "/tmp/other", { dir })).toThrow(/Stopped/);
});
