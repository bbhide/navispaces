import { vi } from "vitest";
import { q } from "@/lib/db";

/** Adds a staff member and signs them in the way local development does. */
export async function signIn(role: "admin" | "sales" | "data", email = `${role}@example.com`): Promise<number> {
  const [row] = await q<{ id: number }>(
    `insert into staff (email, name, role) values ($1, $2, $3)
     on conflict (email) do update set role = excluded.role returning id`,
    [email, `Test ${role}`, role],
  );
  vi.stubEnv("STAFF_DEV_EMAIL", email);
  return row.id;
}

interface LeadOptions {
  consent?: boolean;
  enquiryDaysAgo?: number | null;
  events?: [type: string, slug?: string | null][];
}

/** A lead that may be contacted unless told otherwise, with a browser that belongs to it: visitor-<id>. */
export async function addLead(id: string, phone: string, o: LeadOptions = {}): Promise<void> {
  const { consent = true, enquiryDaysAgo = 1, events = [] } = o;
  await q(
    `insert into leads (id, phone, consent_contact, last_enquiry_at)
     values ($1, $2, $3, now() - make_interval(secs => $4::float8))`,
    [id, phone, consent, enquiryDaysAgo === null ? null : enquiryDaysAgo * 86400],
  );
  await q("insert into visitors (id, lead_id) values ($1, $2)", [`visitor-${id}`, id]);
  for (const [type, slug] of events) await addEvent(id, type, slug);
}

export const addEvent = (leadId: string, type: string, slug: string | null = null, meta: object | null = null) =>
  q("insert into events (visitor_id, type, slug, meta) values ($1, $2, $3, $4)", [
    `visitor-${leadId}`,
    type,
    slug,
    meta && JSON.stringify(meta),
  ]);

export const audits = (action: string) =>
  q<{ who: string; target: string | null; detail: Record<string, unknown> | null }>(
    "select who, target, detail from audit where action = $1 order by id",
    [action],
  );
