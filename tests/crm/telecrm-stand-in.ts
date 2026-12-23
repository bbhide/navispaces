import type { Answer, Seen } from "../integration/stand-in";

export const ORIGIN = "https://next-api.telecrm.in";
export const ENTERPRISE = "ent-42";
export const TOKEN = "asyncTestToken123";

const isDate = (v: unknown) => typeof v === "number" && v > 1e12;
const isText = (v: unknown) => typeof v === "string";
/** The workspace's fields, as the customer is told to make them. Anything else is dropped without a word. */
const FIELDS: Record<string, (v: unknown) => boolean> = {
  lead_score: (v) => typeof v === "number", score_reasons: isText, top_project: isText, interest_level: isText,
  projects_viewed: (v) => Array.isArray(v) && v.every((t) => typeof t === "string" && t.length <= 40),
  last_seen: isDate, first_verified: isDate, call_back_requested: (v) => typeof v === "boolean", call_back_project: isText,
  cost_sheet_downloaded: (v) => typeof v === "boolean", contact_consent: isText, do_not_contact: (v) => typeof v === "boolean",
  navispaces_link: isText, contact_source: isText,
};

/** TeleCRM's create-or-update, as docs.telecrm.in describes it (December 2026). `leads` is what the workspace ends up holding. */
export function workspace(identifier = "phone") {
  const leads = new Map<string, Record<string, unknown>>();
  const timeline: { type: string; fields: Record<string, unknown> }[] = [];
  const reply = (r: Seen): Answer => {
    // Any fault with the key, a Sync token among them, is a 403 in plain text.
    if (r.headers.authorization !== `Bearer ${TOKEN}`) return { status: 403, text: "NOT_AUTHORIZED" };
    if (r.method !== "POST" || r.path !== `/enterprise/${ENTERPRISE}/autoupdatelead`) return { status: 404, text: "Not Found" };
    if (r.headers["content-type"] !== "application/json" || typeof r.body?.fields !== "object") return { status: 400, text: "INVALID_AUTO_UPDATE_LEAD_BODY" };
    const phone = r.body.fields[identifier];
    // No identifier: a 200, and nothing is stored. Their documentation does not show this body.
    if (typeof phone !== "string" || !/^91[6-9]\d{9}$/.test(phone)) return { json: { index: 0, uniqueIdentifier: "", modifiedLeadIds: [], status: "Updated", errorMessage: "" } };
    const old = leads.get(phone);
    const kept = Object.entries(r.body.fields).filter(([k, v]) => k === identifier || FIELDS[k]?.(v));
    leads.set(phone, { ...old, ...Object.fromEntries(kept) });
    for (const a of r.body.actions ?? []) if (a.type === "ACTION_1001") timeline.push(a);
    return { json: { index: 0, uniqueIdentifier: phone, modifiedLeadIds: ["603d2b2f9b1e8a001c8e4f5c"], status: old ? "Updated" : "Created", errorMessage: "" } };
  };
  return { leads, timeline, reply };
}
