import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { PATCH as edit } from "@/app/api/admin/staff/[id]/route";
import { POST as makeLink } from "@/app/api/admin/staff/[id]/link/route";
import { POST as choose } from "@/app/api/desk/password/route";
import { GET as desk } from "@/app/api/desk/route";
import { DELETE as signOut, POST as signIn } from "@/app/api/desk/session/route";
import { q } from "@/lib/db";
import { hashPassword, hashToken } from "@/lib/password";
import { STAFF_COOKIE, TRIES } from "@/lib/staff-auth";
import { call, freshDb, resetCookies } from "../helpers";
import { audits, signIn as devSignIn } from "./helpers";

const origin = "http://localhost:3000";
const GOOD = "correct horse battery";
const post = (h: Parameters<typeof call>[0], body: unknown, ip = "203.0.113.1", method = "POST", params = {}) =>
  call(h, { method, body, params, headers: { origin, "x-forwarded-for": ip } });
const open = async () => (await call(desk)).status;

beforeEach(async () => { await freshDb(); resetCookies(); });
afterEach(() => vi.unstubAllEnvs());

async function person(email = "asha@example.com", role = "sales", password: string | null = GOOD) {
  const [r] = await q<{ id: number }>("insert into staff (email, name, role, password_hash) values ($1, 'Asha', $2, $3) returning id",
    [email, role, password && (await hashPassword(password))]);
  return r.id;
}
const link = async (id: number, hours = 24) =>
  q("insert into staff_password_links (staff_id, token, expires_at) values ($1, $2, now() + make_interval(hours => $3))", [id, hashToken("tok"), hours]);

test("the right password signs in, and signing out ends it", async () => {
  await person();
  expect(await open()).toBe(401);
  const res = await post(signIn, { email: " Asha@Example.com ", password: GOOD });
  expect(res.status).toBe(200);
  expect(res.setCookies.find((c) => c.name === STAFF_COOKIE)?.options).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/" });
  const token = res.cookies[STAFF_COOKIE];
  expect((await q<{ token: string }>("select token from staff_sessions"))[0].token).not.toBe(token);
  expect(await open()).toBe(200);
  expect(await audits("staff_sign_in")).toHaveLength(1);
  await post(signOut, {}, undefined, "DELETE");
  expect(await open()).toBe(401);
  await call(desk, { cookies: { [STAFF_COOKIE]: token } }).then((r) => expect(r.status).toBe(401));
});

test("a wrong password, an unknown email, no password and someone switched off all get the same answer", async () => {
  await person();
  await person("new@example.com", "sales", null);
  await person("off@example.com");
  await q("update staff set active = false where email = 'off@example.com'");
  const answers = [];
  for (const [email, password] of [["asha@example.com", "wrong"], ["nobody@example.com", GOOD], ["new@example.com", GOOD], ["off@example.com", GOOD]])
    answers.push(await post(signIn, { email, password }));
  expect(new Set(answers.map((a) => `${a.status} ${a.text}`)).size).toBe(1);
  expect(answers[0].status).toBe(401);
  expect(await q("select 1 from staff_sessions")).toHaveLength(0);
});

test("guesses sent together are all counted, and a stranger does not lock the owner out", async () => {
  await person();
  const all = await Promise.all(Array.from({ length: TRIES.perPerson + 3 }, () => post(signIn, { email: "asha@example.com", password: "wrong" })));
  expect(all.filter((r) => r.status === 401)).toHaveLength(TRIES.perPerson);
  expect((await post(signIn, { email: "asha@example.com", password: GOOD })).status).toBe(429);
  expect((await post(signIn, { email: "asha@example.com", password: GOOD }, "198.51.100.7")).status).toBe(200);
  await q("update staff_tries set created_at = created_at - interval '16 minutes'");
  expect((await post(signIn, { email: "asha@example.com", password: GOOD })).status).toBe(200);
});

test("sign-in must come from our own pages, and sessions run out", async () => {
  await person();
  expect((await call(signIn, { body: { email: "asha@example.com", password: GOOD }, headers: { origin: "https://elsewhere.example" } })).status).toBe(403);
  await post(signIn, { email: "asha@example.com", password: GOOD });
  await q("update staff_sessions set expires_at = now()");
  expect(await open()).toBe(401);
});

test("a link sets the password once, signs in, and ends the other sessions", async () => {
  const id = await person();
  await post(signIn, { email: "asha@example.com", password: GOOD });
  const old = (await q<{ token: string }>("select token from staff_sessions"))[0].token;
  await link(id);
  for (const bad of ["short", "aaaaaaaaaaaaaaa", "asha-is-my-name"]) expect((await post(choose, { token: "tok", password: bad })).status).toBe(400);
  const next = "another long phrase";
  const both = await Promise.all([post(choose, { token: "tok", password: next }), post(choose, { token: "tok", password: next })]);
  expect(both.map((r) => r.status).sort()).toEqual([200, 400]);
  expect(await q("select 1 from staff_sessions where token = $1", [old])).toHaveLength(0);
  expect((await post(signIn, { email: "asha@example.com", password: GOOD })).status).toBe(401);
  expect((await post(signIn, { email: "asha@example.com", password: next })).status).toBe(200);
});

test("an expired link, a made-up one and one for someone switched off do nothing", async () => {
  const id = await person();
  await link(id, -1);
  expect((await post(choose, { token: "tok", password: "another long phrase" })).status).toBe(400);
  await q("update staff_password_links set expires_at = now() + interval '1 hour'");
  expect((await post(choose, { token: "nope", password: "another long phrase" })).status).toBe(400);
  await q("update staff set active = false");
  expect((await post(choose, { token: "tok", password: "another long phrase" })).status).toBe(400);
});

test("only an admin makes links, and switching someone off ends their sessions and link for good", async () => {
  const id = await person();
  await post(signIn, { email: "asha@example.com", password: GOOD });
  expect((await post(makeLink, {}, undefined, "POST", { id: String(id) })).status).toBe(403);
  await devSignIn("admin");
  const made = await post(makeLink, {}, undefined, "POST", { id: String(id) });
  expect(made.json.link).toMatch(/\/desk\/password#[\w-]{43}$/);
  expect(JSON.stringify(await q("select * from audit"))).not.toContain(made.json.link.split("#")[1]);
  expect((await post(edit, { active: false }, undefined, "PATCH", { id: String(id) })).status).toBe(200);
  expect(await q("select 1 from staff_sessions")).toHaveLength(0);
  expect(await q("select 1 from staff_password_links")).toHaveLength(0);
});

test("with Cloudflare Access set up, even by half, passwords are no way in", async () => {
  await person();
  await post(signIn, { email: "asha@example.com", password: GOOD });
  expect(await open()).toBe(200);
  vi.stubEnv("CF_ACCESS_TEAM", "test-team");
  expect(await open()).toBe(503);
  expect((await post(signIn, { email: "asha@example.com", password: GOOD })).status).toBe(404);
  vi.stubEnv("CF_ACCESS_AUD", "aud-1");
  expect(await open()).toBe(401);
});
