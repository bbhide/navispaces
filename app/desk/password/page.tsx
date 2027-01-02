import type { Metadata } from "next";
import { ChoosePassword, DoorCard } from "@/components/StaffSignIn";
import { PASSWORD_MIN } from "@/lib/password";
import "../desk.css";
import "../../admin/admin.css";

export const metadata: Metadata = { title: "Choose a password", robots: { index: false, follow: false } };

/** Opened from a one-time link (lib/staff-auth.ts, passwordLink). It shows nothing that needs a sign-in. */
export default function PasswordPage() {
  return <DoorCard title="Choose a password"><ChoosePassword min={PASSWORD_MIN} /></DoorCard>;
}
