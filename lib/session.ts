import { cookies } from "next/headers";
import { randomUUID } from "node:crypto";
import { q } from "./db";

const YEAR = 60 * 60 * 24 * 365;
const COOKIE = { httpOnly: true, sameSite: "lax" as const, path: "/", secure: process.env.NODE_ENV === "production" };

export interface Lead {
  id: string;
  phone: string;
  consent_contact: boolean;
  consent_alerts: boolean;
  last_enquiry_at: string | null;
}

/** Every browser gets an anonymous id, so what it did before signing in can be joined to the lead afterwards. */
export async function visitorId(): Promise<string> {
  const jar = await cookies();
  let id = jar.get("vid")?.value;
  if (!id) {
    id = randomUUID();
    jar.set("vid", id, { ...COOKIE, maxAge: YEAR });
  }
  await q("insert into visitors (id) values ($1) on conflict (id) do nothing", [id]);
  return id;
}

export async function currentLead(): Promise<Lead | null> {
  const jar = await cookies();
  const token = jar.get("sid")?.value;
  if (!token) return null;
  const rows = await q<Lead>(
    `select l.id, l.phone, l.consent_contact, l.consent_alerts, l.last_enquiry_at
     from sessions s join leads l on l.id = s.lead_id where s.token = $1`,
    [token],
  );
  return rows[0] ?? null;
}

export async function startSession(leadId: string) {
  const token = randomUUID() + randomUUID();
  await q("insert into sessions (token, lead_id) values ($1, $2)", [token, leadId]);
  (await cookies()).set("sid", token, { ...COOKIE, maxAge: YEAR });
}

export async function endSession() {
  const jar = await cookies();
  const token = jar.get("sid")?.value;
  if (token) await q("delete from sessions where token = $1", [token]);
  jar.delete("sid");
}

export async function record(visitor: string, type: string, slug: string | null = null, meta: unknown = null) {
  await q("insert into events (visitor_id, type, slug, meta) values ($1, $2, $3, $4)", [
    visitor,
    type,
    slug,
    meta ? JSON.stringify(meta) : null,
  ]);
}

/** Accepts 98765 43210, +91 98765 43210, 09876543210. Returns ten digits or null. */
export function normalisePhone(input: string): string | null {
  let d = String(input ?? "").replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : null;
}

export function maskPhone(p: string): string {
  return `${p.slice(0, 2)}xxxxxx${p.slice(-2)}`;
}

export const CONSENT_WORDING = {
  contact: "Call or WhatsApp me about projects I view.",
  alerts: "Send me price and possession alerts.",
};
