import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test } from "vitest";

const root = process.cwd();
const bash = (args: string[], env: Record<string, string>) =>
  spawnSync("bash", args, { env: { HOME: "/root", ...env } as unknown as NodeJS.ProcessEnv, encoding: "utf8" });

/** Stands in for a command that is only on the server. */
function stub(dir: string, name: string, script: string) {
  writeFileSync(path.join(dir, name), `#!/bin/bash\n${script}\n`);
  chmodSync(path.join(dir, name), 0o755);
}

test("the command that fetches the extract sees none of the app's settings", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "fetch-"));
  stub(dir, "runuser", 'shift 3; exec "$@"');
  const out = path.join(dir, "env.txt");
  const r = bash([path.join(root, "scripts/import.sh")], {
    PATH: `${dir}:${process.env.PATH}`, DATABASE_URL: "postgres://secret", OTP_KEY: "secret", JOB_KEY: "secret",
    RERA_EXTRACT_DIR: "/data/extract", RERA_FETCH_TOKEN: "its own; $key", RERA_EXTRACT_FETCH: `env > '${out}'; exit 1`,
  });
  expect([r.status, r.stderr]).toEqual([1, expect.stringContaining("could not be fetched")]);
  const names = readFileSync(out, "utf8").trim().split("\n").map((l) => l.split("=")[0]).filter((n) => !["_", "PWD", "SHLVL", "OLDPWD"].includes(n));
  expect(names.sort()).toEqual(["HOME", "PATH", "RERA_EXTRACT_DIR", "RERA_FETCH_TOKEN"]);
  expect(readFileSync(out, "utf8")).toContain("RERA_FETCH_TOKEN=its own; $key\n");
});

test("a deploy warns when on-screen codes are allowed for nobody", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "deploy-"));
  mkdirSync(path.join(dir, "etc"));
  stub(dir, "sudo", 'exec "$@"');
  // The functions only: main and what follows it are left out.
  const script = path.join(dir, "check.sh");
  const update = readFileSync(path.join(root, "deploy/update.sh"), "utf8").replace(/^\. .*$/m, `. "${root}/deploy/lib.sh"`).replace(/^main "\$@"[^]*$/m, "check_sign_in\n");
  writeFileSync(script, update);
  const check = (settings: string) => {
    writeFileSync(path.join(dir, "etc/navispaces.env"), settings);
    const r = bash([script], { PATH: `${dir}:${process.env.PATH}`, NAVISPACES_ROOT: dir });
    expect(r.status).toBe(0);
    return r.stderr;
  };
  expect(check("ALLOW_SCREEN_OTP=1\n")).toMatch(/^Warning: .*every sign-in will be refused/);
  expect(check("ALLOW_SCREEN_OTP=1\nSCREEN_OTP_NUMBERS=9000000001\n")).toBe("");
  expect(check("ALLOW_SCREEN_OTP=1\nSMS_SENDER=msg91\n")).toBe("");
  expect(check("")).toBe("");
});

test("a live deploy names the client's facts that are missing, and a closed one does not", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "deploy-"));
  mkdirSync(path.join(dir, "etc"));
  stub(dir, "sudo", 'exec "$@"');
  const script = path.join(dir, "check.sh");
  writeFileSync(script, readFileSync(path.join(root, "deploy/update.sh"), "utf8").replace(/^\. .*$/m, `. "${root}/deploy/lib.sh"`).replace(/^main "\$@"[^]*$/m, "check_facts\n"));
  const check = (settings: string) => {
    writeFileSync(path.join(dir, "etc/navispaces-deploy.env"), settings);
    const r = bash([script], { PATH: `${dir}:${process.env.PATH}`, NAVISPACES_ROOT: dir });
    expect(r.status).toBe(0);
    return r.stderr;
  };
  expect(check("")).toBe("");
  const said = check("SITE_LIVE=1\nLEGAL_ENTITY_NAME=Test Company LLP\n");
  expect(said).toContain("AGENT_RERA_NUMBER");
  expect(said).not.toContain("LEGAL_ENTITY_NAME");
});
