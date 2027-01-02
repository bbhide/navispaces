import { ADMIN_SORTS, type AdminFilter } from "@/lib/catalog";
import type { Status, Tier } from "@/lib/types";
import { PUBLIC_NAMES, REASON_NAMES, TIER_NAMES, type PublicState } from "./labels";
import type { Params } from "./table";

const STATUS: Status[] = ["new-launch", "under-construction", "ready"];
const yesNo = (v: string) => (v === "yes" ? true : v === "no" ? false : undefined);

/**
 * Reads the filters of the project list from its address. `values` holds those that were understood, as text, for
 * the boxes and links on the page. The page and "select all that match" both come through here, so they agree.
 */
export function projectFilter(get: (name: string) => string): { values: Params; filter: AdminFilter } {
  const among = (name: string, allowed: readonly string[]) => (allowed.includes(get(name)) ? get(name) : "");
  const values: Params = {
    search: get("search").slice(0, 100),
    area: get("area").slice(0, 60),
    tier: among("tier", Object.keys(TIER_NAMES)),
    public: among("public", Object.keys(PUBLIC_NAMES)),
    reason: among("reason", Object.keys(REASON_NAMES)),
    status: among("status", STATUS),
    pictures: among("pictures", ["yes", "no"]),
    stale: among("stale", ["yes", "no"]),
    developer: get("developer").slice(0, 120),
  };
  const sort = get("sort").replace(/^-/, "");
  const known = ADMIN_SORTS.find((s) => s === sort);
  return {
    values,
    filter: {
      search: values.search || undefined,
      node: values.area || undefined,
      tier: (values.tier || undefined) as Tier | undefined,
      state: (values.public || undefined) as PublicState | undefined,
      reason: (values.reason || undefined) as AdminFilter["reason"],
      status: (values.status || undefined) as Status | undefined,
      pictures: yesNo(values.pictures),
      stale: yesNo(values.stale),
      developer: values.developer || undefined,
      sort: known ?? "name",
      desc: Boolean(known) && get("sort").startsWith("-"),
    },
  };
}
