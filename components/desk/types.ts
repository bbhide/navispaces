/** Shapes shared by the desk page and its API. Safe to import in the browser. */
import type { Interest, Level } from "@/lib/interest";

export const STATUSES = [
  { key: "new", label: "New" },
  { key: "contacted", label: "Contacted" },
  { key: "visit_booked", label: "Visit booked" },
  { key: "booked", label: "Booked" },
  { key: "lost", label: "Lost" },
] as const;
export type LeadStatus = (typeof STATUSES)[number]["key"];
export const statusName = (key: string) => STATUSES.find((s) => s.key === key)?.label ?? key;

export interface DeskLead {
  id: string;
  /** Masked. The full number comes only from the reveal call. */
  phone: string;
  sample: boolean;
  createdAt: string;
  lastSeen: string;
  lastEnquiry: string | null;
  consentAlerts: boolean;
  contact: { ok: boolean; text: string };
  score: number;
  reasons: { label: string; points: number }[];
  /** Names of the projects they touched, the most interesting to them first. */
  projects: string[];
  /** How interested they are in the first of those. */
  interest: Level | null;
  status: LeadStatus;
  ownerId: number | null;
  ownerName: string | null;
  /** Asked for a call back and nobody has answered yet. */
  waiting: boolean;
}

export interface DeskEvent {
  type: string;
  slug: string | null;
  project: string | null;
  meta: Record<string, unknown> | null;
  at: string;
}
export interface DeskNote {
  id: number;
  author: string;
  text: string;
  at: string;
}
/** One line of "Interest by project". */
export interface DeskInterest extends Interest {
  project: string;
}
export interface DeskDetail {
  lead: DeskLead;
  interest: DeskInterest[];
  timeline: DeskEvent[];
  notes: DeskNote[];
  /** Where the lead stands with the customer's CRM. Null when that sync is off. */
  crm: { text: string; at?: string } | null;
}

export interface DeskPerson {
  id: number;
  name: string;
  role: "admin" | "sales" | "data";
}
export interface DeskPage {
  leads: DeskLead[];
  /** Leads matching the filters, on every page. */
  total: number;
  /** Of those, how many may be called or messaged today. */
  reachable: number;
  anonymous: number;
  pageSize: number;
  /** Send back as `since` to get only what changed after this reading. */
  cursor: string;
  /** Too much changed to send as a difference: load the page again. */
  reload?: boolean;
  me?: DeskPerson;
  staff?: DeskPerson[];
}
