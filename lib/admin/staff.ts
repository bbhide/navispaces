import { z } from "zod";
import { audit } from "@/lib/audit";
import { q, tx, type Query } from "@/lib/db";
import type { Role, Staff } from "@/lib/staff";
import { usesAccess } from "@/lib/staff";
import { makeLink, shutOut } from "@/lib/staff-auth";
import { required } from "./fields";
import { Refusal } from "./http";
import { clampPage } from "./table";

const role = z.enum(["admin", "sales", "data"], { error: "Choose a role." });
export const staffBody = z.object({
  email: z.preprocess((v) => (typeof v === "string" ? v.trim().toLowerCase() : v), z.email("Enter a full email address.").max(200)),
  name: required("The name", 80),
  role,
});
export const staffEditBody = z.object({ role: role.optional(), active: z.boolean().optional() });

export interface StaffRow { id: number; email: string; name: string; role: Role; active: boolean; created_at: Date; has_password: boolean }

export const listStaff = () => q<StaffRow>("select id, email, name, role, active, created_at, password_hash is not null as has_password from staff order by active desc, name, id");

export async function addStaff(by: Pick<Staff, "email">, b: z.output<typeof staffBody>): Promise<void> {
  await tx(async (run) => {
    const [added] = await run("insert into staff (email, name, role) values ($1, $2, $3) on conflict (email) do nothing returning id", [b.email, b.name, b.role]);
    if (!added) throw new Refusal(`${b.email} is already on the staff list. Change them there.`, 409);
    await audit(by, "staff_add", `staff:${b.email}`, { role: b.role }, run);
  });
}

/** Locks every admin row, so two admins removing each other at the same moment cannot leave none. */
const admins = (run: Query) => run<{ id: number }>("select id from staff where role = 'admin' and active order by id for update");

export async function editStaff(by: Pick<Staff, "id" | "email">, id: number, b: z.output<typeof staffEditBody>): Promise<void> {
  await tx(async (run) => {
    const active = await admins(run);
    const [old] = await run<StaffRow>("select id, email, role, active from staff where id = $1 for update", [id]);
    if (!old) throw new Refusal("That person is not on the staff list.", 404);
    const next = { role: b.role ?? old.role, active: b.active ?? old.active };
    if (next.role === old.role && next.active === old.active) return;
    const stops = old.role === "admin" && old.active && !(next.role === "admin" && next.active);
    if (stops && !active.some((a) => a.id !== id)) throw new Refusal("This is the last admin. Make someone else an admin first.", 409);
    if (id === by.id) throw new Refusal("You cannot switch yourself off or change your own role. Ask another admin.", 409);
    await run("update staff set role = $2, active = $3 where id = $1", [id, next.role, next.active]);
    if (!next.active) await shutOut(run, id);
    if (next.role !== old.role) await audit(by, "staff_role", `staff:${old.email}`, { from: old.role, to: next.role }, run);
    if (next.active !== old.active) await audit(by, next.active ? "staff_on" : "staff_off", `staff:${old.email}`, null, run);
  });
}

/** A new one-time link for choosing a password. Their present password works until they use it. */
export async function linkFor(by: Pick<Staff, "email">, id: number): Promise<string> {
  if (usesAccess()) throw new Refusal("Staff sign in through Cloudflare Access here, without a password.", 409);
  return tx(async (run) => {
    const [person] = await run<{ email: string; active: boolean }>("select email, active from staff where id = $1 for update", [id]);
    if (!person) throw new Refusal("That person is not on the staff list.", 404);
    if (!person.active) throw new Refusal("Switch this person on first.", 409);
    await audit(by, "staff_password_link", `staff:${person.email}`, null, run);
    return makeLink(run, id);
  });
}

export interface AuditRow { id: number; who: string; action: string; target: string | null; detail: Record<string, unknown> | null; at: Date }

export const ACTIVITY_PAGE = 50;

export interface ActivityFilter { who?: string; action?: string; /** Days as YYYY-MM-DD in India, both included. */ from?: string; to?: string }

/** The audit list, newest first, with how many entries match. A page past the end is answered with the last one. */
export async function activity(f: ActivityFilter, page = 1, size = ACTIVITY_PAGE): Promise<{ rows: AuditRow[]; total: number; page: number }> {
  const where = `($1::text is null or who = $1) and ($2::text is null or action = $2)
    and ($3::date is null or at >= $3::date::timestamp at time zone 'Asia/Kolkata')
    and ($4::date is null or at < ($4::date + 1)::timestamp at time zone 'Asia/Kolkata')`;
  const params = [f.who || null, f.action || null, f.from || null, f.to || null];
  const [{ n: total }] = await q<{ n: number }>(`select count(*)::int as n from audit where ${where}`, params);
  const at = clampPage(page, size, total);
  const rows = await q<AuditRow>(`select id, who, action, target, detail, at from audit where ${where} order by id desc limit $5 offset $6`, [...params, size, (at - 1) * size]);
  return { rows, total, page: at };
}

export async function activityFilters(): Promise<{ people: string[]; actions: string[] }> {
  const [people, actions] = await Promise.all([
    q<{ v: string }>("select distinct who as v from audit order by v"),
    q<{ v: string }>("select distinct action as v from audit order by v"),
  ]);
  return { people: people.map((r) => r.v), actions: actions.map((r) => r.v) };
}
