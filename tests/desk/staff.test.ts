import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { GET as desk } from "@/app/api/desk/route";
import { q } from "@/lib/db";
import { call, freshDb } from "../helpers";
import { signIn } from "./helpers";

const ISSUER = "https://test-team.cloudflareaccess.com";
let keys: Awaited<ReturnType<typeof generateKeyPair>>;
let stranger: Awaited<ReturnType<typeof generateKeyPair>>;

beforeAll(async () => {
  keys = await generateKeyPair("RS256");
  stranger = await generateKeyPair("RS256");
  const jwk = { ...(await exportJWK(keys.publicKey)), kid: "k1", alg: "RS256", use: "sig" };
  vi.stubGlobal("fetch", async (url: string | URL) => {
    expect(String(url)).toBe(`${ISSUER}/cdn-cgi/access/certs`);
    return Response.json({ keys: [jwk] });
  });
});
beforeEach(freshDb);
afterEach(() => vi.unstubAllEnvs());

function access() {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("CF_ACCESS_TEAM", "test-team");
  vi.stubEnv("CF_ACCESS_AUD", "aud-1");
}
const token = (claims: Record<string, unknown>, o: { aud?: string; exp?: string; key?: CryptoKey } = {}) =>
  new SignJWT(claims)
    .setProtectedHeader({ alg: "RS256", kid: "k1" })
    .setIssuer(ISSUER)
    .setAudience(o.aud ?? "aud-1")
    .setIssuedAt()
    .setExpirationTime(o.exp ?? "5m")
    .sign(o.key ?? keys.privateKey);
const open = async (jwt?: string) => call(desk, { headers: jwt ? { "cf-access-jwt-assertion": jwt } : {} });

test("nobody gets in without a sign-in", async () => {
  expect((await open()).status).toBe(401);
});

test("the local sign-in works for a staff member and for nobody else", async () => {
  await signIn("sales");
  expect((await open()).status).toBe(200);
  vi.stubEnv("STAFF_DEV_EMAIL", "someone@example.com");
  expect((await open()).status).toBe(403);
});

test("production ignores the local sign-in and says when Access is half set up", async () => {
  await signIn("admin");
  vi.stubEnv("NODE_ENV", "production");
  expect((await open()).status).toBe(401);
  vi.stubEnv("CF_ACCESS_TEAM", "test-team");
  const res = await open();
  expect(res.status).toBe(503);
  expect(res.json.error).toBe("Staff sign-in is not configured.");
  access();
  expect((await open()).status).toBe(401);
});

test("a signed header maps to the staff row, whatever the case of the email", async () => {
  await signIn("sales", "asha@example.com");
  access();
  const res = await open(await token({ email: "Asha@Example.com" }));
  expect(res.status).toBe(200);
  expect(res.json.me).toMatchObject({ name: "Test sales", role: "sales" });
});

test("forged, expired, misdirected and nameless sign-ins are refused", async () => {
  await signIn("sales", "asha@example.com");
  access();
  const email = "asha@example.com";
  expect((await open("not-a-token")).status).toBe(401);
  expect((await open(await token({ email }, { key: stranger.privateKey }))).status).toBe(401);
  expect((await open(await token({ email }, { exp: "-1m" }))).status).toBe(401);
  expect((await open(await token({ email }, { aud: "another-app" }))).status).toBe(401);
  expect((await open(await token({ common_name: "service" }))).status).toBe(403);
});

test("switched-off staff and the wrong role are refused", async () => {
  await signIn("data");
  expect((await open()).status).toBe(403);
  await signIn("sales");
  await q("update staff set active = false");
  expect((await open()).status).toBe(403);
});

test("the audit cannot be rewritten", async () => {
  await signIn("sales");
  await open();
  await expect(q("update audit set who = 'x'")).rejects.toThrow("cannot be changed");
  await expect(q("delete from audit")).rejects.toThrow("cannot be changed");
});
