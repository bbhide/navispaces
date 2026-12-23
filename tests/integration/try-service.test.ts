import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, expect, test, vi } from "vitest";
import { standIn, type Answer } from "./stand-in";

/* scripts/try-service.mjs, run as a person would run it. A file loaded first sends its requests to the stand-in and
   refuses every other address, so no test can reach a provider. */
let dir: string;
beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), "try-"));
  writeFileSync(path.join(dir, "redirect.mjs"), `
    const real = globalThis.fetch;
    globalThis.fetch = (input, init) => {
      const url = String(input instanceof Request ? input.url : input);
      if (!url.startsWith(process.env.TEST_FROM + "/")) throw new Error("blocked " + url);
      return real(url.replace(process.env.TEST_FROM, process.env.TEST_TO), init);
    };`);
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));
afterEach(() => vi.unstubAllGlobals());

const SETTINGS = {
  MSG91_AUTH_KEY: "msg91TestKeyAbc123", MSG91_TEMPLATE_ID: "flow-1",
  WHATSAPP_API_URL: "https://graph.facebook.com/v23.0/1/messages", WHATSAPP_API_TOKEN: "EAAtesttoken", WHATSAPP_ALERT_TEMPLATE: "price_alert",
  EMAIL_API_URL: "https://api.resend.com/emails", EMAIL_API_KEY: "re_testkey123", EMAIL_FROM: "alerts@example.com",
  TELECRM_ENTERPRISE_ID: "ent-42", TELECRM_TOKEN: "telecrmTestToken",
  CF_ZONE_ID: "zone1", CF_PURGE_TOKEN: "purge-token",
};

async function run(origin: string, args: string[], answer: Answer, env: Record<string, string> = SETTINGS) {
  const provider = await standIn(origin, () => answer);
  try {
    return await new Promise<{ code: number | null; out: string; seen: typeof provider.seen }>((done) => {
      const child = spawn(process.execPath, ["--import", path.join(dir, "redirect.mjs"), "--experimental-strip-types", "--no-warnings", "scripts/try-service.mjs", ...args], {
        env: { PATH: process.env.PATH, NODE_ENV: "production", TEST_FROM: origin, TEST_TO: `http://127.0.0.1:${provider.port}`, ...env } as NodeJS.ProcessEnv,
      });
      let out = "";
      child.stdout.on("data", (d) => (out += d));
      child.stderr.on("data", (d) => (out += d));
      child.on("close", (code) => done({ code, out, seen: provider.seen }));
    });
  } finally {
    await provider.close();
  }
}

test.each<[string, string, string, Answer, Answer]>([
  ["sms", "9000000001", "https://control.msg91.com", { json: { type: "success", message: "5e1e" } }, { json: { type: "error", message: "bad key msg91TestKeyAbc123", code: "207" } }],
  ["whatsapp", "9000000001", "https://graph.facebook.com", { json: { messages: [{ id: "wamid.x", message_status: "accepted" }] } }, { status: 401, json: { error: { code: 190, message: "EAAtesttoken expired" } } }],
  ["telecrm", "9000000001", "https://next-api.telecrm.in", { json: { index: 0, uniqueIdentifier: "919000000001", modifiedLeadIds: ["603d2b2f9b1e8a001c8e4f5c"], status: "Created", errorMessage: "" } }, { status: 403, text: "NOT_AUTHORIZED telecrmTestToken" }],
  ["email", "me@example.com", "https://api.resend.com", { json: { id: "1" } }, { status: 401, json: { name: "missing_api_key", message: "re_testkey123" } }],
  ["purge", "/about", "https://api.cloudflare.com", { json: { success: true, errors: [], result: { id: "zone1" } } }, { json: { success: false, errors: [{ code: 1016, message: "purge-token" }] } }],
])("try %s", async (service, target, origin, yes, no) => {
  const dry = await run(origin, [service, target], yes);
  expect(dry).toMatchObject({ code: 1, seen: [] });
  expect(dry.out).toContain("Nothing was sent");

  const good = await run(origin, [service, target, "--send"], yes);
  expect(good.out).toContain("Result: accepted.");
  expect(good.code).toBe(0);
  expect(good.seen).toHaveLength(1);
  if (service === "telecrm") expect(good.out).toContain("does NOT prove that the fields were kept");

  const bad = await run(origin, [service, target, "--send"], no);
  expect(bad.out).toContain("Result: NOT accepted.");
  expect(bad.out).toContain("[secret]"); // the provider's words are shown, our keys are not
  for (const key of ["msg91TestKeyAbc123", "EAAtesttoken", "re_testkey123", "purge-token", "telecrmTestToken"]) expect(bad.out).not.toContain(key);
  expect(bad.code).toBe(1);
  expect(bad.seen).toHaveLength(1);
});

test("missing settings, a wrong target and a wrong option stop it before anything is sent", async () => {
  const origin = "https://control.msg91.com";
  const yes = { json: { type: "success" } };
  for (const [args, env, words] of [
    [["sms", "9000000001", "--send"], {}, "Not set: MSG91_AUTH_KEY, MSG91_TEMPLATE_ID"],
    [["sms", "12345", "--send"], SETTINGS, "ten digits"],
    [["purge", "https://elsewhere.example/", "--send"], SETTINGS, "Give a path"],
    [["email", "nobody", "--send"], SETTINGS, "one email address"],
    [["sms", "9000000001", "--sned"], SETTINGS, "Unknown option"],
    [["fax", "9000000001", "--send"], SETTINGS, "Usage"],
  ] as [string[], Record<string, string>, string][]) {
    const r = await run(origin, args, yes, env);
    expect(r).toMatchObject({ code: 1, seen: [] });
    expect(r.out).toContain(words);
  }
});
