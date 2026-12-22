import { audit } from "@/lib/audit";
import { q } from "@/lib/db";
import { scorePending } from "@/lib/score";
import { requireStaff } from "@/lib/staff";
import { refuseOtherOrigin } from "@/lib/validate";
import { statusName } from "@/components/desk/types";
import { fail, LEAD_COLUMNS, leadWhere, readBody, toDeskLeads, type LeadRow } from "../_lib";

const HEAD = ["Lead", "Number (masked)", "Status", "Owner", "Score", "Can be contacted", "Wants alerts", "First verified", "Last seen", "Last enquiry", "Projects viewed", "Sample"];

/** Quotes a cell, and stops a spreadsheet from running text that starts like a formula. */
function cell(v: string | number): string {
  const s = typeof v === "string" && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** India time, in a form spreadsheets read as a date. */
const ist = (iso: string | null) =>
  iso ? new Date(new Date(iso).getTime() + 330 * 60_000).toISOString().slice(0, 16).replace("T", " ") : "";

/** The leads matching the filters { status?, owner?, search? } as CSV. Admins only. Numbers stay masked. */
export async function POST(req: Request) {
  const refused = refuseOtherOrigin(req);
  if (refused) return refused;
  const staff = await requireStaff("admin");
  if (staff instanceof Response) return staff;
  const body = await readBody(req);
  if (!body) return fail(400, "Body must be JSON.");
  const filter = leadWhere(body);
  if ("error" in filter) return fail(400, filter.error);

  await scorePending();
  const rows = await q<LeadRow>(
    `select ${LEAD_COLUMNS} from leads l left join staff o on o.id = l.owner_id where ${filter.where}
     order by l.score desc, l.last_seen_at desc nulls last, l.id`,
    filter.params,
  );
  const leads = await toDeskLeads(rows);
  await audit(staff, "lead_export", null, {
    rows: leads.length,
    status: body.status || null,
    owner: body.owner || null,
    search: body.search || null,
  });
  const lines = leads.map((l) =>
    [
      l.id, l.phone, statusName(l.status), l.ownerName ?? "", l.score, l.contact.ok ? "Yes" : "No", l.consentAlerts ? "Yes" : "No",
      ist(l.createdAt), ist(l.lastSeen), ist(l.lastEnquiry), l.projects.join("; "), l.sample ? "Yes" : "No",
    ].map(cell).join(","),
  );
  // The leading mark tells Excel the file is UTF-8.
  return new Response(`\uFEFF${[HEAD.join(","), ...lines].join("\r\n")}\r\n`, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="navispaces-leads-${new Date().toISOString().slice(0, 10)}.csv"`,
      "cache-control": "no-store",
    },
  });
}
