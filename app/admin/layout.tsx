import type { Metadata } from "next";
import { StaffDoor } from "@/components/StaffSignIn";
import { checkStaff, usesAccess } from "@/lib/staff";
import { StaffShell } from "./_ui/StaffShell";
import "../desk/desk.css";
import "./admin.css";

export const metadata: Metadata = { title: { default: "Admin", template: "%s | Admin" }, robots: { index: false, follow: false } };

/** The frame round every admin page. Each page checks the sign-in again for itself: a layout is not run on every visit. */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const check = await checkStaff("data");
  if (!check.ok) {
    // Someone who works on the sales desk may have followed the wrong link.
    const desk = check.status === 403 && (await checkStaff("sales")).ok;
    return <StaffDoor title="Admin" form={check.form} error={check.error} signOut={check.status === 403 && !usesAccess()} other={desk ? { href: "/desk", name: "Go to the sales desk" } : undefined} />;
  }
  return <StaffShell name={check.staff.name} role={check.staff.role} signOut={!usesAccess()}>{children}</StaffShell>;
}
