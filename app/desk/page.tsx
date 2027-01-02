import type { Metadata } from "next";
import { StaffShell } from "../admin/_ui/StaffShell";
import { Desk } from "@/components/Desk";
import { StaffDoor } from "@/components/StaffSignIn";
import { checkStaff, usesAccess } from "@/lib/staff";
import "./desk.css";
import "../admin/admin.css";

export const metadata: Metadata = { title: "Sales desk", robots: { index: false, follow: false } };

/** Alerts link here with ?lead=<id>. */
export default async function DeskPage({ searchParams }: { searchParams: Promise<{ lead?: string | string[] }> }) {
  const check = await checkStaff("sales");
  if (!check.ok) {
    const admin = check.status === 403 && (await checkStaff("data")).ok;
    return <StaffDoor title="Sales desk" form={check.form} error={check.error} signOut={check.status === 403 && !usesAccess()} other={admin ? { href: "/admin", name: "Go to the admin" } : undefined} />;
  }
  const { lead } = await searchParams;
  return (
    <StaffShell name={check.staff.name} role={check.staff.role} signOut={!usesAccess()}>
      <Desk initialLead={typeof lead === "string" ? lead : undefined} />
    </StaffShell>
  );
}
