import type { ReasonCode } from "@/lib/publish";
import type { Tier } from "@/lib/types";

/** What staff are shown for each stored field, in previews and the activity list. */
export const LABELS: Record<string, string> = {
  name: "Name", developer: "Developer", node: "Area", status: "Status", possession: "Possession", towers: "Towers", floors: "Floors",
  units: "Homes", rate_per_sqft: "Asking rate per sq ft", floor_rise: "Floor rise per sq ft", floor_rise_from: "Floor rise from floor",
  parking: "Parking", other_charges: "Other charges", maintenance_per_sqft: "Maintenance per sq ft a month", amenities: "Amenities",
  description: "Description", website: "Developer's website", tour3d: "3D tour", price_source: "Price source", last_checked: "Last checked", tier: "Tier",
  held_reason: "Reason held", published: "Published", slug: "Address", lat: "Latitude", lon: "Longitude",
  position_checked: "Position checked", configs: "Flats", phases: "MahaRERA registrations", boundary: "Boundary",
  // The same under the names of the read model, which the import's changes are kept by.
  ratePerSqft: "Asking rate per sq ft", priceMin: "Lowest price", priceMax: "Highest price", floorRise: "Floor rise per sq ft",
  floorRiseFrom: "Floor rise from floor", otherCharges: "Other charges", maintenancePerSqft: "Maintenance per sq ft a month",
};

const ACTIONS: Record<string, string> = {
  project_add: "Added the project", project_edit: "Changed facts", project_area: "Changed the area", project_flats: "Changed the flats",
  project_registrations: "Changed registrations", project_position: "Saved the position", project_publish: "Published", project_unpublish: "Unpublished",
  project_tier: "Changed the tier", project_address: "Changed the address", project_export: "Exported projects", price_change: "Recorded a price",
  price_checked: "Marked as checked", import: "Updated by the import",
};
/** What staff did, in words. One not listed here is shown by its stored name. */
export const actionName = (action: string) => ACTIONS[action] ?? action.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());

export const TIER_NAMES: Record<Tier, string> = { full: "Full", register: "Register", held: "Held" };

/** Each thing that stops a project being public, in a word or two, for filters and counts. */
export const REASON_NAMES: Record<ReasonCode, string> = {
  held: "Held", facts: "Name or status", developer: "Developer", node: "Area", position: "Position not checked", rera: "MahaRERA number",
  qr: "QR code address", "price-source": "Price source", costs: "Cost sheet", flats: "Flats", "last-checked": "No date checked",
  "future-check": "Date checked is in the future", "unchecked-45-days": "Not checked for 45 days",
};

/** How a project stands with the public. Every project is exactly one of the first three. */
export const PUBLIC_NAMES = { yes: "Public", ready: "Ready to publish", blocked: "Blocked", no: "Not public" } as const;
export type PublicState = keyof typeof PUBLIC_NAMES;
