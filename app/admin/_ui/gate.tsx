import { checkStaff, type Role, type Staff } from "@/lib/staff";

/** Every page starts with this: the staff member, or what to show instead of the page. */
export async function gate(role: Role): Promise<{ staff: Staff; refused?: undefined } | { staff?: undefined; refused: React.JSX.Element }> {
  const check = await checkStaff(role);
  return check.ok ? { staff: check.staff } : { refused: <p className="error" role="alert">{check.error}</p> };
}

export type Search = Promise<Record<string, string | string[] | undefined>>;

/** One value of a search parameter. */
export const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() ?? "";
export const pageNumber = (v: string | string[] | undefined) => Math.min(10_000, Math.max(1, Math.floor(Number(one(v))) || 1));

export const when = (d: Date) => d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
