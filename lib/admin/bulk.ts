import { z } from "zod";
import { audit } from "@/lib/audit";
import { adminProjects, type AdminProject } from "@/lib/catalog";
import { csvFile } from "@/lib/csv";
import { statusLabel } from "@/lib/format";
import { promotersOf } from "@/lib/publish";
import type { Staff } from "@/lib/staff";
import { text } from "./fields";
import { Refusal } from "./http";
import { PUBLIC_NAMES, TIER_NAMES } from "./labels";
import { checkedToday, saveNode, setPublished, setTier, tierBody } from "./projects";
import { together } from "./save";

/** One change to many projects. Each goes through the same function as on its own page, so the rules and the record are the same. */

export const BULK_LIMIT = 500;

const slugs = z.array(z.string().min(1).max(100), { error: "Send a list of projects." })
  .min(1, "Choose at least one project.").max(BULK_LIMIT, `Choose ${BULK_LIMIT} projects at most.`)
  .transform((list) => [...new Set(list)]);
export const bulkBody = z.discriminatedUnion("action", [
  z.object({ action: z.literal("publish"), slugs }),
  z.object({ action: z.literal("unpublish"), slugs }),
  z.object({ action: z.literal("checked"), slugs }),
  z.object({ action: z.literal("export"), slugs }),
  z.object({ action: z.literal("tier"), slugs, ...tierBody.shape }),
  z.object({ action: z.literal("area"), slugs, node: text("The area", 60) }),
], { error: "Choose what to do." });
export type BulkInput = z.output<typeof bulkBody>;

export interface Refused { slug: string; name: string; error: string; reasons: string[] }
export interface BulkResult { done: string[]; refused: Refused[] }

/** Does what it can. A project that is refused, or fails, does not stop the rest, and is in the answer with the reason. */
export async function runBulk(staff: Pick<Staff, "email">, b: Exclude<BulkInput, { action: "export" }>): Promise<BulkResult> {
  // Wrong for every project alike, so it is said once.
  if (b.action === "tier" && b.tier === "held" && !b.reason) throw new Refusal("Say why they are held. Other staff will see the reason.");
  const names = new Map((await adminProjects({ slugs: b.slugs })).map((p) => [p.slug, p.name]));
  const one = (slug: string): Promise<unknown> => {
    switch (b.action) {
      case "publish": return setPublished(staff, slug, true);
      case "unpublish": return setPublished(staff, slug, false);
      case "checked": return checkedToday(staff, slug);
      case "tier": return setTier(staff, slug, b.tier, b.reason);
      case "area": return saveNode(staff, slug, b.node);
    }
  };
  const out: BulkResult = { done: [], refused: [] };
  await together(async () => {
    for (const slug of b.slugs) {
      try {
        await one(slug);
        out.done.push(slug);
      } catch (e) {
        if (!(e instanceof Refusal)) console.error(`bulk ${b.action}: ${slug}:`, e);
        const [error, reasons] = e instanceof Refusal ? [e.message, e.reasons] : ["It was not saved. Try this one again.", []];
        out.refused.push({ slug, name: names.get(slug) || slug, error, reasons });
      }
    }
  });
  return out;
}

export const publicState = (p: Pick<AdminProject, "isPublic" | "reasons">) => (p.isPublic ? "yes" : p.reasons.length ? "blocked" : "ready");

/** Empty when neither staff nor the register gives one. The read model itself fills that gap with a guess. */
export function statusText(p: Pick<AdminProject, "staff" | "register">): string {
  const s = p.staff?.status ?? p.register?.status;
  return s ? statusLabel(s) : "";
}

const HEAD = ["Project", "Address", "Developer", "Registered promoter", "Area", "Tier", "Status", "Possession", "Public", "What blocks it",
  "Asking rate per sq ft", "MahaRERA numbers", "Pictures", "Last checked", "Sample"];

export async function exportProjects(staff: Pick<Staff, "email">, list: string[]): Promise<Response> {
  const found = new Map((await adminProjects({ slugs: list })).map((p) => [p.slug, p]));
  const rows = list.flatMap((slug) => found.get(slug) ?? []); // in the order asked for
  await audit(staff, "project_export", null, { rows: rows.length });
  return csvFile("navispaces-projects", HEAD, rows.map((p) => [
    p.name, p.slug, p.developer, promotersOf(p.phases).join("; "), p.nodeName, TIER_NAMES[p.tier], statusText(p), p.possession,
    PUBLIC_NAMES[publicState(p)], p.reasons.map((r) => r.text).join(" "), p.ratePerSqft ?? "", p.phases.flatMap((h) => h.reraNo ?? []).join("; "),
    p.media.length, p.lastChecked, p.sample ? "Yes" : "No",
  ]));
}
