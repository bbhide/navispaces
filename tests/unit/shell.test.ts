import { spawn, spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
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

/** One function of deploy/update.sh by itself, on a made-up server. Give it the two settings files and what curl prints. */
function deployStep(step: string) {
  const dir = mkdtempSync(path.join(tmpdir(), "deploy-"));
  mkdirSync(path.join(dir, "etc"));
  stub(dir, "sudo", 'exec "$@"');
  const script = path.join(dir, "check.sh");
  writeFileSync(script, readFileSync(path.join(root, "deploy/update.sh"), "utf8").replace(/^\. .*$/m, `. "${root}/deploy/lib.sh"`).replace(/^main "\$@"[^]*$/m, `${step}\n`));
  return ({ deploy = "", app = "", curl = "" }: { deploy?: string; app?: string; curl?: string }) => {
    writeFileSync(path.join(dir, "etc/navispaces-deploy.env"), deploy);
    writeFileSync(path.join(dir, "etc/navispaces.env"), app);
    stub(dir, "curl", `echo '${curl}'`);
    const r = bash([script], { PATH: `${dir}:${process.env.PATH}`, NAVISPACES_ROOT: dir, HEALTH_TRIES: "1" });
    return { status: r.status, said: r.stderr };
  };
}

test("a live deploy warns of the client's facts that are missing, and a closed one does not", () => {
  const check = deployStep("check_facts");
  expect(check({})).toEqual({ status: 0, said: "" });
  const { status, said } = check({ deploy: "SITE_LIVE=1\nLEGAL_ENTITY_NAME=Test Company LLP\n" });
  expect(status).toBe(0);
  expect(said).toContain("REGISTERED_ADDRESS");
  expect(said).not.toContain("LEGAL_ENTITY_NAME");
});

test("a live deploy stops before it builds when a fact the law wants is missing", () => {
  const check = deployStep("check_required_facts");
  expect(check({})).toEqual({ status: 0, said: "" });
  const stopped = check({ deploy: "SITE_LIVE=1\nLEGAL_ENTITY_NAME=Test Company LLP\nGRIEVANCE_OFFICER= \n" });
  expect(stopped.status).toBe(1);
  expect(stopped.said).toMatch(/^Stopped: .*: AGENT_RERA_NUMBER GRIEVANCE_OFFICER GRIEVANCE_EMAIL\n$/);
  expect(check({ deploy: "SITE_LIVE=1\nAGENT_RERA_NUMBER=T\nLEGAL_ENTITY_NAME=T\nGRIEVANCE_OFFICER=T\nGRIEVANCE_EMAIL=t@example.com\n" })).toEqual({ status: 0, said: "" });
  const main = readFileSync(path.join(root, "deploy/update.sh"), "utf8").split("\nmain() {")[1];
  expect(main.indexOf("check_required_facts")).toBeGreaterThan(0);
  expect(main.indexOf("check_required_facts")).toBeLessThan(main.indexOf('build "$rel"'));
});

test("a release with no public projects is refused on the built-in database and only mentioned on Postgres", () => {
  const check = deployStep("has_projects");
  const health = (n: number | null) => `{"ok":true,"commit":"abc","publicProjects":${n},"backup":{"ageHours":2}}`;
  expect(check({ curl: health(12) })).toEqual({ status: 0, said: "" });
  const empty = check({ curl: health(0) });
  expect([empty.status, empty.said]).toEqual([1, expect.stringContaining("ALLOW_SAMPLE=1")]);
  const fresh = check({ curl: health(0), app: "DATABASE_URL=postgres://x\n" });
  expect([fresh.status, fresh.said]).toEqual([0, expect.stringMatching(/^Warning: no project is public yet/)]);
  expect(check({ curl: health(null) })).toEqual({ status: 0, said: expect.stringMatching(/^Warning: /) });
});

/** scripts/check-release.sh against a small stand-in for the site. Returns its lines. */
async function release(state: "live" | "blocked", { detail, words = "", hide }: { detail: boolean; words?: string; hide?: string }) {
  const server = createServer((req, res) => {
    const body = req.url === "/api/health" ? JSON.stringify({ ok: true, ...(detail && { commit: "abc", database: "postgres", sampleData: false, publicProjects: 3 }) })
      : `<html><script>"prototype"</script><p>${words}</p><script async>"invented"</script></html>`;
    res.end(body);
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  // Only the tools named here can be found, so that one can be missing.
  const bin = mkdtempSync(path.join(tmpdir(), "bin-"));
  for (const tool of ["curl", "awk", "grep", "sed", "sort", "paste", "cut", "tr", "head", "tail", "cat", "mktemp", "rm", "cp"]) {
    if (tool !== hide) symlinkSync(spawnSync("which", [tool], { encoding: "utf8" }).stdout.trim(), path.join(bin, tool));
  }
  const child = spawn("/bin/bash", [path.join(root, "scripts/check-release.sh"), `http://127.0.0.1:${(server.address() as AddressInfo).port}`, "--expect", state],
    { env: { PATH: bin } as unknown as NodeJS.ProcessEnv });
  let said = "";
  child.stdout.on("data", (d) => { said += d; });
  child.stderr.on("data", (d) => { said += d; });
  const status = await new Promise((done) => child.on("close", done));
  server.close();
  return { status, said };
}

test("the release check says what it could not see, and on a live site that is a failure", async () => {
  expect((await release("live", { detail: false })).said).toMatch(/^FAIL {2}not checked: sample data.*JOB_KEY/m);
  expect((await release("blocked", { detail: false })).said).toMatch(/^skip {2}sample data.*JOB_KEY/m);
  const seen = (await release("live", { detail: true })).said;
  expect(seen).toMatch(/^ok {4}no sample projects or leads/m);
  expect(seen).not.toContain("not checked");
});

test("the release check finds prototype wording that a person would read, and needs its tools", async () => {
  expect((await release("live", { detail: true })).said).toMatch(/^ok {4}\/about has no prototype wording/m);
  expect((await release("live", { detail: true, words: "To be added" })).said).toMatch(/^FAIL {2}\/about still says: To be added$/m);
  expect(await release("live", { detail: true, hide: "awk" })).toEqual({ status: 2, said: expect.stringContaining("needs awk") });
});
