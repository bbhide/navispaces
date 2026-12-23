import { COMPANY } from "./site";
import { neverReached } from "./sms";

/**
 * TeleCRM's Async API: POST /enterprise/{enterpriseId}/autoupdatelead (docs.telecrm.in, read December 2026). Checked
 * against a local stand-in only: we have no workspace yet. It creates the lead, or updates the one with the same
 * number. Fields we leave out keep their value there.
 *
 * TELECRM_ENTERPRISE_ID, TELECRM_TOKEN  from Settings, Website and API, in TeleCRM. The token must be an Async one.
 * TELECRM_FIELDS                        JSON: which of our facts goes into which of their fields. DEFAULTS below.
 * TELECRM_ACTION_CODE                   the number of a custom action. Unset: no timeline entries are sent.
 * TELECRM_ACTION_NOTE_FIELD             the API name of that action's text field. Default "note".
 *
 * TeleCRM drops a field it does not know, or whose value has the wrong type, and says nothing. So names and types
 * come only from the map, and must match the workspace.
 */
const ORIGIN = "https://next-api.telecrm.in";

type FieldType = "text" | "number" | "date" | "list" | "checkbox";
type Value = string | number | boolean | Date | string[];

/** Each fact: the field it goes into and its type unless the map says otherwise, then the types it can be sent as. */
const DEFAULTS = {
  phone: ["phone", "text"], // the workspace's lead identifier
  score: ["lead_score", "number", "text"],
  reasons: ["score_reasons", "text"],
  topProject: ["top_project", "text"],
  interest: ["interest_level", "text"],
  projects: ["projects_viewed", "list", "text"],
  lastSeen: ["last_seen", "date", "text"],
  verified: ["first_verified", "date", "text"],
  callback: ["call_back_requested", "checkbox", "text"],
  callbackProject: ["call_back_project", "text"],
  costSheet: ["cost_sheet_downloaded", "checkbox", "text"],
  consent: ["contact_consent", "text"],
  doNotContact: ["do_not_contact", "checkbox", "text"],
  link: ["navispaces_link", "text"],
  source: ["contact_source", "text"],
} satisfies Record<string, [string, FieldType, ...FieldType[]]>;
export type Fact = keyof typeof DEFAULTS;
export type Facts = Partial<Record<Fact, Value>> & { phone: string };

export interface CrmLead {
  facts: Facts;
  /** For the lead's timeline there: what they asked for since the last send. */
  note?: string;
}
/** `id` is the CRM's own id for the lead. `refused` is a short code for a no about this one lead. */
export type CrmSender = (lead: CrmLead) => Promise<{ id: string | null } | { refused: string }>;

/** Nothing can go to anyone, so the run stops. The words are for the log and never hold a number. */
export class CrmStopped extends Error {
  code: string;
  /** The lead in hand may have got through all the same. */
  maybe: boolean;
  constructor(message: string, code: string, maybe = false) {
    super(message);
    this.code = code;
    this.maybe = maybe;
  }
}
const wrong = (message: string) => new CrmStopped(message, "settings");

type FieldMap = Partial<Record<Fact, { name: string; type: FieldType }>>;

/** DEFAULTS with TELECRM_FIELDS on top: {"score": "api_name", "projects": {"name": "api_name", "type": "text"}, "reasons": null}. */
export function fieldMap(text = process.env.TELECRM_FIELDS): FieldMap {
  let own: unknown = {};
  try {
    if (text?.trim()) own = JSON.parse(text);
  } catch {
    throw wrong("TELECRM_FIELDS is not valid JSON");
  }
  if (!own || typeof own !== "object" || Array.isArray(own)) throw wrong("TELECRM_FIELDS must be a JSON object");
  const map: FieldMap = {};
  for (const [fact, [name, type]] of Object.entries(DEFAULTS)) map[fact as Fact] = { name, type: type as FieldType };
  for (const [key, v] of Object.entries(own)) {
    if (!Object.hasOwn(DEFAULTS, key)) throw wrong(`TELECRM_FIELDS names a fact we do not have: ${key}. We have ${Object.keys(DEFAULTS).join(", ")}`);
    const fact = key as Fact;
    if (v === null) {
      // Without the first nothing can be stored, and without the second nobody there hears that consent is gone.
      if (fact === "phone" || fact === "doNotContact") throw wrong(`TELECRM_FIELDS cannot leave out ${fact}`);
      delete map[fact];
      continue;
    }
    const { name, type = map[fact]!.type } = (typeof v === "string" ? { name: v } : v) as { name?: unknown; type?: FieldType };
    if (typeof name !== "string" || !name.trim()) throw wrong(`TELECRM_FIELDS has no field name for ${fact}`);
    const allowed: string[] = DEFAULTS[fact].slice(1);
    if (!allowed.includes(type)) throw wrong(`TELECRM_FIELDS: ${fact} can be sent as ${allowed.join(" or ")}`);
    map[fact] = { name: name.trim(), type };
  }
  const names = Object.values(map).map((f) => f.name);
  const twice = names.find((n, i) => names.indexOf(n) !== i);
  if (twice) throw wrong(`TELECRM_FIELDS puts two facts into ${twice}`);
  return map;
}

export const indiaTime = (d: Date) =>
  d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

/** TeleCRM reads a date only as milliseconds or in the workspace's own format, and cuts a tag off at 40 characters. */
function convert(v: Value, type: FieldType): unknown {
  if (type === "date") return (v as Date).getTime();
  if (type === "list") return [...new Set((v as string[]).map((s) => s.slice(0, 40)))];
  if (type !== "text") return v;
  if (v instanceof Date) return indiaTime(v);
  if (typeof v === "boolean") return v ? "Yes" : "No";
  return Array.isArray(v) ? v.join(", ") : String(v);
}

/** The `fields` of the request. A fact we do not have is left out, so that what the team typed there stays. */
export function toFields(facts: Facts, map: FieldMap): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [fact, field] of Object.entries(map)) {
    const v = facts[fact as Fact];
    if (v === undefined || v === "" || (Array.isArray(v) && !v.length)) continue;
    // Country code and number, no plus: the form their documentation recommends.
    out[field.name] = fact === "phone" ? `91${v}` : convert(v, field.type);
  }
  return out;
}

/** Words such as LEAD_NOT_FOUND. Anything else in an answer could repeat the number, so it is not kept. */
const codeIn = (text: unknown) => String(text ?? "").match(/\b[A-Z]{2,}(?:_[A-Z]+)+\b/)?.[0].slice(0, 60);

/** Throws CrmStopped when a setting is missing or wrong. */
export function telecrm(): CrmSender {
  const enterprise = process.env.TELECRM_ENTERPRISE_ID?.trim();
  const token = process.env.TELECRM_TOKEN?.trim();
  if (!enterprise || !token) throw wrong("TELECRM_ENTERPRISE_ID or TELECRM_TOKEN is not set");
  const map = fieldMap();
  const action = process.env.TELECRM_ACTION_CODE?.trim();
  // Without the prefix, or with a code that is not a number, TeleCRM drops the entry and says nothing.
  const code = action?.match(/^(?:ACTION_)?(\d+)$/)?.[1];
  if (action && !code) throw wrong("TELECRM_ACTION_CODE must be the custom action's number");
  const noteField = process.env.TELECRM_ACTION_NOTE_FIELD?.trim() || "note";

  return async (lead) => {
    let res: Response;
    let text: string;
    try {
      res = await fetch(`${ORIGIN}/enterprise/${encodeURIComponent(enterprise)}/autoupdatelead`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({
          fields: toFields(lead.facts, map),
          ...(code && lead.note && { actions: [{ type: `ACTION_${code}`, fields: { [noteField]: lead.note } }] }),
        }),
        redirect: "manual", // the number goes to this address and no other
        signal: AbortSignal.timeout(10_000),
      });
      text = await res.text();
    } catch (e) {
      if (neverReached(e)) throw new CrmStopped("TeleCRM could not be reached", "unreachable");
      throw new CrmStopped("TeleCRM did not answer", "no_answer", true);
    }
    const http = `HTTP ${res.status}`;
    if (res.status === 401 || res.status === 403)
      throw new CrmStopped(`TeleCRM did not accept the key (${http}). The token must be an Async token, and still exist`, "key");
    if (res.status === 429) throw new CrmStopped(`TeleCRM's limit of requests an hour is used up (${http})`, "limit");
    if (res.status === 400) return { refused: codeIn(text) ?? "http_400" };
    if (res.status !== 200) throw new CrmStopped(`TeleCRM did not take the lead (${http})`, `http_${res.status}`, res.status >= 500);
    let reply: { status?: unknown; modifiedLeadIds?: unknown; errorMessage?: unknown } | null = null;
    try {
      reply = JSON.parse(text);
    } catch {}
    if (reply?.status === "Error") return { refused: codeIn(reply.errorMessage) ?? "error" };
    const id = Array.isArray(reply?.modifiedLeadIds) ? reply.modifiedLeadIds[0] : null;
    if ((reply?.status === "Created" || reply?.status === "Updated") && typeof id === "string" && /^[\w-]{1,64}$/.test(id)) return { id };
    // A request without the workspace's identifier also gets a 200, and is dropped.
    throw new CrmStopped(`TeleCRM's answer names no stored lead (${http}). Check that the phone field is the workspace's lead identifier`, "unreadable", true);
  };
}

const log: CrmSender = async (lead) => {
  console.log(`crm (not sent, development only): ${Object.keys(toFields(lead.facts, fieldMap())).join(", ")}${lead.note ? ", with a note" : ""}`);
  return { id: null };
};

/** Throws CrmStopped when nothing can be sent. Call it only when crmOn(). */
export function getCrmSender(): CrmSender {
  const production = process.env.NODE_ENV === "production";
  const name = process.env.CRM_SENDER?.trim();
  if (name === "log" && !production) return log;
  if (name !== "telecrm") throw wrong(`CRM_SENDER must be telecrm${name === "log" ? " in production" : ""}`);
  // No number goes to a company the privacy notice does not name.
  if (production && !COMPANY.crmProvider) throw wrong("the site was built without CRM_PROVIDER_NAME, so the privacy notice does not say who receives numbers");
  return telecrm();
}

/** For the desk and the audit record. */
export const crmName = () => (process.env.CRM_SENDER?.trim() === "log" ? "the log (development)" : "TeleCRM");
