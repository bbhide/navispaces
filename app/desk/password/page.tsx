import type { Metadata } from "next";
import { ChoosePassword } from "@/components/StaffSignIn";
import { PASSWORD_MIN } from "@/lib/password";
import "../desk.css";

export const metadata: Metadata = { title: "Choose a password", robots: { index: false, follow: false } };

/** Opened from a one-time link (lib/staff-auth.ts, passwordLink). It shows nothing that needs a sign-in. */
export default function PasswordPage() {
  return (
    <main className="page" data-clarity-mask="true">
      <h1>Choose a password</h1>
      <ChoosePassword min={PASSWORD_MIN} />
    </main>
  );
}
