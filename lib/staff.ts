import { headers } from "next/headers";
import { createRemoteJWKSet, errors, jwtVerify } from "jose";
import { q } from "./db";
import { sessionEmail } from "./staff-auth";

export type Role = "admin" | "sales" | "data";
export interface Staff {
  id: number;
  email: string;
  name: string;
  role: Role;
}
export type StaffCheck = { ok: true; staff: Staff } | { ok: false; status: 401 | 403 | 503; error: string; form?: true };

const refuse = (status: 401 | 403 | 503, error: string): StaffCheck => ({ ok: false, status, error });

// One key set per team address. jose keeps the keys in memory and fetches them again when Cloudflare rotates them.
const keySets = new Map<string, ReturnType<typeof createRemoteJWKSet>>();
function keysFor(issuer: string) {
  let keys = keySets.get(issuer);
  if (!keys) keySets.set(issuer, (keys = createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`))));
  return keys;
}

/**
 * Cloudflare Access is used as soon as either of its settings is there, and then it is the only way in: with one of
 * them missing nobody gets in, rather than falling back to passwords. Without both, staff use an email and a password.
 */
export const usesAccess = () => Boolean(process.env.CF_ACCESS_TEAM || process.env.CF_ACCESS_AUD);

/** The email this browser is signed in as, or the reason there is none. `form` means a password would do. */
async function signedInEmail(): Promise<string | StaffCheck> {
  const production = process.env.NODE_ENV === "production";
  const team = process.env.CF_ACCESS_TEAM;
  const audience = process.env.CF_ACCESS_AUD;
  const token = (await headers()).get("cf-access-jwt-assertion");

  // Local development has no Cloudflare in front of it. In production this setting is never read.
  if (!production && !token && process.env.STAFF_DEV_EMAIL) return process.env.STAFF_DEV_EMAIL;

  if (!usesAccess()) return (await sessionEmail()) ?? { ok: false, status: 401, error: "Sign in as staff first.", form: true };
  if (!team || !audience) return refuse(503, "Staff sign-in is not configured.");
  if (!token) return refuse(401, "Sign in as staff first.");
  const issuer = `https://${team}.cloudflareaccess.com`;
  try {
    const { payload } = await jwtVerify(token, keysFor(issuer), {
      issuer,
      audience,
      algorithms: ["RS256"],
      requiredClaims: ["exp"],
      clockTolerance: 10, // seconds. A new token is valid from this moment by Cloudflare's clock, not ours
    });
    // Service tokens carry no email. Every action here must belong to a named person.
    if (typeof payload.email === "string" && payload.email) return payload.email;
    return refuse(403, "This sign-in has no email address, so it cannot be matched to a staff member.");
  } catch (e) {
    // A bad token is the caller's problem. Failing to fetch Cloudflare's keys is ours.
    if (e instanceof errors.JOSEError && !(e instanceof errors.JWKSTimeout) && !(e instanceof errors.JWKSInvalid) && e.code !== "ERR_JOSE_GENERIC")
      return refuse(401, "Your staff sign-in is not valid or has expired. Reload the page to sign in again.");
    console.error("staff: could not check a sign-in", e instanceof Error ? e.message : e);
    return refuse(503, "Staff sign-in could not be checked. Try again in a minute.");
  }
}

/** For pages: who is signed in, or why not. An admin passes every role check. */
export async function checkStaff(role?: Role): Promise<StaffCheck> {
  const email = await signedInEmail();
  if (typeof email !== "string") return email;
  const [row] = await q<Staff & { active: boolean }>(
    "select id, email, name, role, active from staff where email = $1",
    [email.trim().toLowerCase()],
  );
  if (!row || !row.active) return refuse(403, "You are signed in, but you are not on the staff list. Ask an admin to add you.");
  if (role && row.role !== role && row.role !== "admin") return refuse(403, "Your role does not allow this.");
  return { ok: true, staff: { id: row.id, email: row.email, name: row.name, role: row.role } };
}

/**
 * For API routes. Returns the staff member, or the response to send back:
 *
 *   const staff = await requireStaff("sales");
 *   if (staff instanceof Response) return staff;
 */
export async function requireStaff(role?: Role): Promise<Staff | Response> {
  const check = await checkStaff(role);
  if (check.ok) return check.staff;
  return Response.json({ error: check.error }, { status: check.status, headers: { "cache-control": "no-store" } });
}
