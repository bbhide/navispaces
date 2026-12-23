import { exportJWK, exportSPKI, generateKeyPair, SignJWT } from "jose";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { q } from "@/lib/db";
import { PER_CALL, purgeEverything, purgePaths } from "@/lib/purge";
import { SITE } from "@/lib/site";
import { requireStaff } from "@/lib/staff";
import { passedTurnstile } from "@/lib/turnstile";
import { call, freshDb } from "../helpers";
import { shortTimeouts, standIn, watchLog, type Answer, type Seen } from "./stand-in";

let provider: Awaited<ReturnType<typeof standIn>>;
let log: () => string;
beforeEach(() => {
  log = watchLog();
});
afterEach(async () => {
  await provider.close();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("clearing the cache", () => {
  // The shape, 1016 and 1092 are documented. The other codes only stand for "some code".
  const no = (status: number, code: number): Answer => ({ status, json: { success: false, errors: [{ code, message: "no" }], messages: [], result: null } });
  function api(r: Seen): Answer {
    if (r.method !== "POST" || r.path !== "/client/v4/zones/zone1/purge_cache") return no(404, 7003);
    if (r.headers.authorization !== "Bearer purge-token") return no(403, 10000);
    const { files, purge_everything, ...more } = r.body;
    if (Object.keys(more).length || (files && purge_everything)) return no(400, 1092);
    if (files && (files.length > 100 || files.some((f: string) => !/^https?:\/\//.test(f)))) return no(400, 1016);
    if (!files && purge_everything !== true) return no(400, 1012);
    return { json: { success: true, errors: [], messages: [], result: { id: "zone1" } } };
  }
  beforeEach(async () => {
    provider = await standIn("https://api.cloudflare.com", api);
    vi.stubEnv("CF_ZONE_ID", "zone1");
    vi.stubEnv("CF_PURGE_TOKEN", "purge-token");
  });

  test("addresses and the whole cache, in the documented form", async () => {
    await purgePaths(Array.from({ length: PER_CALL + 1 }, (_, i) => `/p${i}`));
    await purgeEverything();
    expect(provider.seen.map((r) => r.body.files?.length ?? r.body)).toEqual([PER_CALL, 1, { purge_everything: true }]);
    expect(provider.seen[0].body.files[0]).toBe(`${SITE.url}/p0`);
    expect(log()).toBe("");
  });

  test.each<[string, Answer, RegExp]>([
    ["a 200 that refuses some addresses", no(200, 1016), /HTTP 200, code 1016/],
    ["a token without the right", no(403, 10000), /HTTP 403, code 10000/],
    ["too many", no(429, 971), /HTTP 429/],
    ["their fault", { status: 502, text: "bad gateway" }, /HTTP 502/],
  ])("logged, never thrown: %s", async (_name, answer, reason) => {
    provider.reply = () => answer;
    await purgePaths(["/"]);
    expect(log()).toMatch(reason);
    expect(log()).not.toContain("purge-token");
  });

  test("no answer: gives up after one call", async () => {
    const limits = shortTimeouts();
    provider.reply = () => "hang";
    await purgePaths(Array.from({ length: 90 }, (_, i) => `/p${i}`));
    expect(limits).toEqual([5000]);
  });
});

describe("Turnstile", () => {
  const no = (...codes: string[]): Answer => ({ json: { success: false, "error-codes": codes } });
  function siteverify(r: Seen): Answer {
    if (r.method !== "POST" || r.path !== "/turnstile/v0/siteverify" || !String(r.headers["content-type"]).startsWith("application/json")) return no("bad-request");
    if (!r.body.secret) return no("missing-input-secret");
    if (r.body.secret !== "ts-secret") return no("invalid-input-secret");
    if (!r.body.response) return no("missing-input-response");
    if (!/^[0-9a-f-]{36}$/.test(r.body.idempotency_key)) return no("bad-request");
    if (r.body.response !== "good") return no("invalid-input-response");
    return { json: { success: true, "error-codes": [], challenge_ts: "2026-12-23T00:00:00Z", hostname: "example.com", action: "", cdata: "" } };
  }
  beforeEach(async () => {
    provider = await standIn("https://challenges.cloudflare.com", siteverify);
    vi.stubEnv("TURNSTILE_SECRET", "ts-secret");
  });

  test("a good answer passes; a bad, used or missing one does not, quietly", async () => {
    expect(await passedTurnstile("good")).toBe(true);
    expect(await passedTurnstile("bad")).toBe(false);
    provider.reply = () => no("timeout-or-duplicate");
    expect(await passedTurnstile("good")).toBe(false);
    const asked = provider.seen.length;
    expect(await passedTurnstile(undefined)).toBe(false);
    expect(provider.seen).toHaveLength(asked);
    expect(log()).toBe("");
  });

  test("a wrong secret is refused and logged, without the secret", async () => {
    vi.stubEnv("TURNSTILE_SECRET", "wrong-secret");
    expect(await passedTurnstile("good")).toBe(false);
    expect(provider.seen).toHaveLength(1);
    expect(log()).toContain("invalid-input-secret");
    expect(log()).not.toContain("wrong-secret");
  });

  test("their fault is tried once more with the same key, then refused", async () => {
    let first = true;
    provider.reply = (r) => (first ? ((first = false), no("internal-error")) : siteverify(r));
    expect(await passedTurnstile("good")).toBe(true);
    const [a, b] = provider.seen;
    expect(a.body.idempotency_key).toBe(b.body.idempotency_key);
    const limits = shortTimeouts();
    for (const answer of ["hang", "drop", { status: 500, text: "oops" }] as Answer[]) {
      provider.reply = () => answer;
      expect(await passedTurnstile("good")).toBe(false);
    }
    expect(limits).toEqual(Array(6).fill(5000));
  });
});

describe("Cloudflare Access tokens", () => {
  type Pair = Awaited<ReturnType<typeof generateKeyPair>>;
  const jwk = async (k: Pair, kid: string) => ({ ...(await exportJWK(k.publicKey)), kid, alg: "RS256", use: "sig" });
  let team: string, issuer: string, one: Pair, n = 0;

  beforeEach(async () => {
    await freshDb();
    await q("insert into staff (email, name, role) values ('sam@example.com', 'Sam', 'sales')");
    // The app remembers keys for each team address, so each test is a new team.
    team = `team-${++n}`;
    issuer = `https://${team}.cloudflareaccess.com`;
    one = await generateKeyPair("RS256", { extractable: true });
    const certs = { keys: [await jwk(one, "k1")], public_cert: {}, public_certs: [] };
    provider = await standIn(issuer, (r) => (r.path === "/cdn-cgi/access/certs" ? { json: certs } : { status: 404, text: "" }));
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("CF_ACCESS_TEAM", team);
    vi.stubEnv("CF_ACCESS_AUD", "aud-1");
  });

  const now = () => Math.floor(Date.now() / 1000);
  const claims = (o: object = {}) => ({ aud: ["aud-1"], iss: issuer, email: "sam@example.com", type: "app", sub: "u1", iat: now(), nbf: now(), exp: now() + 300, ...o });
  const sign = (o: object = {}, key: Pair["privateKey"] = one.privateKey, kid = "k1") =>
    new SignJWT(claims(o)).setProtectedHeader({ alg: "RS256", kid, typ: "JWT" }).sign(key);
  const enter = async (token: string) => {
    const r = await call(async () => {
      const s = await requireStaff("sales");
      return s instanceof Response ? s : Response.json({ email: s.email });
    }, { headers: { "cf-access-jwt-assertion": token } });
    return r.status;
  };

  test("a good token enters; the keys are read once", async () => {
    expect(await enter(await sign())).toBe(200);
    expect(await enter(await sign())).toBe(200);
    expect(provider.seen).toHaveLength(1);
  });

  test("wrong audience, wrong issuer, expired, not valid yet, no expiry, and no person", async () => {
    expect(await enter(await sign({ aud: ["aud-2"] }))).toBe(401);
    expect(await enter(await sign({ iss: "https://other.cloudflareaccess.com" }))).toBe(401);
    expect(await enter(await sign({ iat: now() - 900, nbf: now() - 900, exp: now() - 60 }))).toBe(401);
    expect(await enter(await sign({ nbf: now() + 300, exp: now() + 600 }))).toBe(401);
    expect(await enter(await sign({ exp: undefined }))).toBe(401);
    expect(await enter(await sign({ email: undefined, common_name: "service.access" }))).toBe(403);
    // A clock a few seconds behind Cloudflare's is not a reason to turn someone away.
    expect(await enter(await sign({ nbf: now() + 5 }))).toBe(200);
  });

  test("a key we have not seen is refused until Cloudflare publishes it", async () => {
    expect(await enter(await sign())).toBe(200);
    const two = await generateKeyPair("RS256", { extractable: true });
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 60_000 });
    expect(await enter(await sign({}, two.privateKey, "k2"))).toBe(401);
    expect(provider.seen).toHaveLength(2); // it asked again
    const both = { keys: [await jwk(one, "k1"), await jwk(two, "k2")] };
    provider.reply = () => ({ json: both });
    vi.setSystemTime(Date.now() + 60_000);
    expect(await enter(await sign({}, two.privateKey, "k2"))).toBe(200);
    expect(await enter(await sign())).toBe(200); // the old key overlaps
    expect(await enter(await sign({}, two.privateKey, "k1"))).toBe(401); // another key under a known name
  });

  test("alg none, and HS256 signed with the public key", async () => {
    const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
    expect(await enter(`${b64({ alg: "none", kid: "k1" })}.${b64(claims())}.`)).toBe(401);
    const pem = new TextEncoder().encode(await exportSPKI(one.publicKey));
    expect(await enter(await new SignJWT(claims()).setProtectedHeader({ alg: "HS256", kid: "k1" }).sign(pem))).toBe(401);
  });

  test("keys that cannot be read are our problem, not a bad sign-in", async () => {
    const limits = shortTimeouts();
    for (const answer of [{ status: 500, text: "oops" }, { json: { nothing: true } }, "drop"] as Answer[]) {
      provider.reply = () => answer;
      expect(await enter(await sign())).toBe(503);
    }
    provider.reply = () => "hang";
    expect(await enter(await sign())).toBe(503);
    expect(limits.every((ms) => ms <= 5000)).toBe(true);
    expect(log()).toContain("could not check a sign-in");
  });
});

describe("IndexNow", () => {
  test("the documented form; any refusal is logged without the key", async () => {
    vi.resetModules();
    vi.stubEnv("SITE_LIVE", "1");
    vi.stubEnv("INDEXNOW_KEY", "abcdef12-3456");
    const { SITE: live } = await import("@/lib/site");
    const { indexNow, KEY_PATH } = await import("@/lib/indexnow");
    provider = await standIn("https://api.indexnow.org", (r) => {
      const { host, key, keyLocation, urlList, ...more } = r.body;
      const good = r.method === "POST" && r.path === "/indexnow" && r.headers["content-type"] === "application/json; charset=utf-8" && !Object.keys(more).length;
      if (!good) return { status: 400, text: "" };
      if (!/^[a-zA-Z0-9-]{8,128}$/.test(key) || new URL(keyLocation).host !== host) return { status: 403, text: "" };
      return { status: urlList.every((u: string) => new URL(u).host === host) ? 202 : 422, text: "" };
    });
    expect(live.live).toBe(true);
    await indexNow(["/projects/a", "/projects/a", "//evil.example/x", "/projects/b"]);
    expect(provider.seen[0].body).toMatchObject({ urlList: [`${live.url}/projects/a`, `${live.url}/projects/b`], keyLocation: live.url + KEY_PATH });
    expect(log()).toBe("");
    for (const status of [403, 429, 500]) {
      provider.reply = () => ({ status, text: "" });
      await indexNow(["/projects/a"]);
      expect(log()).toContain(`IndexNow answered ${status}`);
    }
    const limits = shortTimeouts();
    provider.reply = () => "hang";
    await indexNow(["/projects/a"]);
    expect(limits).toEqual([10_000]);
    expect(log()).not.toContain("abcdef12");
  });
});
