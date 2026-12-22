import type { Metadata } from "next";
import { Desk } from "@/components/Desk";
import { checkStaff } from "@/lib/staff";
import "./desk.css";

export const metadata: Metadata = { title: "Sales desk", robots: { index: false, follow: false } };

/** Alerts link here with ?lead=<id>. */
export default async function DeskPage({ searchParams }: { searchParams: Promise<{ lead?: string | string[] }> }) {
  const check = await checkStaff("sales");
  if (!check.ok)
    return (
      <main className="page" data-clarity-mask="true">
        <h1>Sales desk</h1>
        <p className="error desk-foot" role="alert">{check.error}</p>
      </main>
    );
  const { lead } = await searchParams;
  return (
    <div data-clarity-mask="true">
      <Desk initialLead={typeof lead === "string" ? lead : undefined} />
    </div>
  );
}
