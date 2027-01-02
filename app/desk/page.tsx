import type { Metadata } from "next";
import { Desk } from "@/components/Desk";
import { StaffSignIn, StaffSignOut } from "@/components/StaffSignIn";
import { checkStaff, usesAccess } from "@/lib/staff";
import "./desk.css";

export const metadata: Metadata = { title: "Sales desk", robots: { index: false, follow: false } };

/** Alerts link here with ?lead=<id>. */
export default async function DeskPage({ searchParams }: { searchParams: Promise<{ lead?: string | string[] }> }) {
  const check = await checkStaff("sales");
  if (!check.ok)
    return (
      <main className="page" data-clarity-mask="true">
        <h1>Sales desk</h1>
        {check.form ? <StaffSignIn /> : <p className="error desk-foot" role="alert">{check.error}</p>}
        {check.status === 403 && !usesAccess() && <StaffSignOut />}
      </main>
    );
  const { lead } = await searchParams;
  return (
    <div data-clarity-mask="true">
      {!usesAccess() && <StaffSignOut />}
      <Desk initialLead={typeof lead === "string" ? lead : undefined} />
    </div>
  );
}
