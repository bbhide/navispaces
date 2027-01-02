import type { Metadata } from "next";
import { StaffSignIn, StaffSignOut } from "@/components/StaffSignIn";
import { checkStaff, usesAccess } from "@/lib/staff";
import { AdminNav } from "./_ui/AdminNav";
import "../desk/desk.css";
import "./admin.css";

export const metadata: Metadata = { title: { default: "Admin", template: "%s | Admin" }, robots: { index: false, follow: false } };

/** The frame round every admin page. Each page checks the sign-in again for itself: a layout is not run on every visit. */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const check = await checkStaff("data");
  if (!check.ok)
    return (
      <main className="page" data-clarity-mask="true">
        <h1>Admin</h1>
        {check.form ? <StaffSignIn /> : <p className="error desk-foot" role="alert">{check.error}</p>}
        {check.status === 403 && !usesAccess() && <StaffSignOut />}
      </main>
    );
  return (
    <div className="admin" data-clarity-mask="true">
      <AdminNav admin={check.staff.role === "admin"} name={check.staff.name} signOut={!usesAccess()} />
      <main className="admin-main">{children}</main>
    </div>
  );
}
