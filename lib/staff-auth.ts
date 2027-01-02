import { cookies } from "next/headers";
import { z } from "zod";
import { audit } from "./audit";
import { q, tx, type Query } from "./db";
import { hashPassword, hashToken, LINK_HOURS, newToken, PASSWORD_MAX, PASSWORD_MIN, passwordMatches } from "./password";
import { SITE } from "./site";
import { keyedHash } from "./sms";

/** Staff sign-in with an email and a password. lib/staff.ts decides when it is used and what each role may do. */

const SECURE = process.env.NODE_ENV === "production";
export const STAFF_COOKIE = SECURE ? "__Host-staff" : "staff";
/** One working day. Not renewed on use. */
const SESSION_HOURS = 12;

export const TRIES = {
  minutes: 15,
  /** For one email from one address, so a stranger elsewhere cannot shut its owner out. */
  perPerson: 5,
  /** For one address, whichever emails it tries. An office shares one. */
  perAddress: 20,
  /** For one email from everywhere, against guessing from many addresses. */
  perEmail: 50,
};

const email = z.string().max(200).transform((v) => v.trim().toLowerCase());
export const signInBody = z.object({ email, password: z.string().min(1).max(PASSWORD_MAX * 4) });
export const choosePasswordBody = z.object({
  token: z.string().min(1).max(100),
  password: z
    .string()
    .min(PASSWORD_MIN, `Use at least ${PASSWORD_MIN} characters.`)
    .max(PASSWORD_MAX, `Use at most ${PASSWORD_MAX} characters.`)
    .refine((v) => new Set(v).size >= 5, "That password is too easy to guess."),
});

type Answer = { ok: true } | { ok: false; status: 400 | 401 | 429; error: string };

/** Counts the try before the password is looked at, so that guesses sent together cannot share one count. */
async function countTry(emailHash: string, ipHash: string): Promise<number | null> {
  return tx(async (t) => {
    await t("select pg_advisory_xact_lock(20270102)");
    const [n] = await t<{ person: number; address: number; email: number }>(
      `select (count(*) filter (where email_hash = $1 and ip_hash = $2))::int as person,
         (count(*) filter (where ip_hash = $2))::int as address, (count(*) filter (where email_hash = $1))::int as email
       from staff_tries where created_at > now() - make_interval(mins => $3)`,
      [emailHash, ipHash, TRIES.minutes],
    );
    if (n.person >= TRIES.perPerson || n.address >= TRIES.perAddress || n.email >= TRIES.perEmail) return null;
    const [row] = await t<{ id: number }>("insert into staff_tries (email_hash, ip_hash) values ($1, $2) returning id", [emailHash, ipHash]);
    return row.id;
  });
}

async function startSession(t: Query, staffId: number): Promise<string> {
  const token = newToken();
  await t("insert into staff_sessions (token, staff_id, expires_at) values ($1, $2, now() + make_interval(hours => $3))", [hashToken(token), staffId, SESSION_HOURS]);
  return token;
}

const setCookie = async (token: string, maxAge: number) =>
  void (await cookies()).set(STAFF_COOKIE, token, { httpOnly: true, sameSite: "lax", path: "/", secure: SECURE, maxAge });

export async function signIn(b: z.output<typeof signInBody>, address: string): Promise<Answer> {
  const emailHash = keyedHash("staff-email", b.email);
  const tried = await countTry(emailHash, keyedHash("address", address));
  if (tried === null) return { ok: false, status: 429, error: `Too many tries. Wait ${TRIES.minutes} minutes, then try again.` };
  const [row] = await q<{ id: number; email: string; password_hash: string | null; active: boolean }>(
    "select id, email, password_hash, active from staff where email = $1", [b.email]);
  const right = await passwordMatches(b.password, row?.password_hash ?? null);
  // One answer for every reason, so nobody learns who is on the staff list.
  const wrong = { ok: false, status: 401, error: "That email and password do not match." } as const;
  if (!right || !row.active) return wrong;
  const token = await tx(async (t) => {
    // Again under a lock: the password may have changed, or the person been switched off, while it was checked.
    const [still] = await t("select 1 from staff where id = $1 and active and password_hash = $2 for update", [row.id, row.password_hash]);
    if (!still) return null;
    await t("delete from staff_tries where id = $1", [tried]);
    await audit(row, "staff_sign_in", `staff:${row.email}`, null, t);
    return startSession(t, row.id);
  });
  if (!token) return wrong;
  await setCookie(token, SESSION_HOURS * 3600);
  return { ok: true };
}

/** The email of whoever this browser is signed in as. checkStaff looks at the staff list itself. */
export async function sessionEmail(): Promise<string | null> {
  const token = (await cookies()).get(STAFF_COOKIE)?.value;
  if (!token) return null;
  const [row] = await q<{ email: string }>(
    "select s.email from staff_sessions x join staff s on s.id = x.staff_id where x.token = $1 and x.expires_at > now()", [hashToken(token)]);
  return row?.email ?? null;
}

export async function signOut(): Promise<void> {
  const token = (await cookies()).get(STAFF_COOKIE)?.value;
  if (token) await q("delete from staff_sessions where token = $1", [hashToken(token)]);
  await setCookie("", 0);
}

/** Ends every session and takes back any link. For someone switched off. */
export async function shutOut(t: Query, staffId: number): Promise<void> {
  await t("delete from staff_sessions where staff_id = $1", [staffId]);
  await t("delete from staff_password_links where staff_id = $1", [staffId]);
}

/** The part after # never leaves the browser, so the token is in no server log and no Referer. */
export const passwordLink = (token: string) => `${SITE.url}/desk/password#${token}`;

export async function makeLink(t: Query, staffId: number): Promise<string> {
  const token = newToken();
  await t(
    `insert into staff_password_links (staff_id, token, expires_at) values ($1, $2, now() + make_interval(hours => $3))
     on conflict (staff_id) do update set token = excluded.token, expires_at = excluded.expires_at`,
    [staffId, hashToken(token), LINK_HOURS],
  );
  return passwordLink(token);
}

/** Sets the password the link was made for and signs this browser in. Everywhere else is signed out. */
export async function choosePassword(b: z.output<typeof choosePasswordBody>): Promise<Answer> {
  const stale = { ok: false, status: 400, error: "This link has been used or has expired. Ask an admin for a new one." } as const;
  // Before the slow hash, so that made-up links cost the server nothing.
  const find = "select l.staff_id as id, s.email from staff_password_links l join staff s on s.id = l.staff_id where l.token = $1 and l.expires_at > now() and s.active";
  const [link] = await q<{ id: number; email: string }>(find, [hashToken(b.token)]);
  if (!link) return stale;
  if (b.password.toLowerCase().includes(link.email.split("@")[0]) || b.password.toLowerCase().includes("navispaces"))
    return { ok: false, status: 400, error: "Do not use your email or the site's name in the password." };
  const hash = await hashPassword(b.password);
  const token = await tx(async (t) => {
    await t("select 1 from staff where id = $1 for update", [link.id]);
    const [used] = await t("delete from staff_password_links where token = $1 and expires_at > now() returning 1", [hashToken(b.token)]);
    if (!used) return null;
    await t("update staff set password_hash = $2, password_set_at = now() where id = $1", [link.id, hash]);
    await t("delete from staff_sessions where staff_id = $1", [link.id]);
    await audit(link, "staff_password_set", `staff:${link.email}`, null, t);
    return startSession(t, link.id);
  });
  if (!token) return stale;
  await setCookie(token, SESSION_HOURS * 3600);
  return { ok: true };
}
