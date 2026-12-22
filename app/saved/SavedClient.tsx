"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/Auth";
import { useSavedSlugs } from "@/components/SaveButton";

/** The page is made on the server, so ask for it again after signing in or out, or after removing a project. */
export function SavedSync({ signedIn, shown }: { signedIn: boolean; shown: string[] }) {
  const router = useRouter();
  const { me, ready } = useAuth();
  const list = useSavedSlugs();
  const now = list && [...list].sort().join();
  const before = [...shown].sort().join();
  const changed = ready && (Boolean(me) !== signedIn || (now !== null && now !== before));
  useEffect(() => {
    if (changed) router.refresh();
  }, [changed, now, router]);
  return null;
}

export function SignInButton() {
  const { openLogin } = useAuth();
  return <button type="button" className="btn" onClick={openLogin}>Sign in</button>;
}

export function AlertsSetting({ on }: { on: boolean }) {
  const { me, setMe } = useAuth();
  const [error, setError] = useState("");
  const checked = me ? me.consentAlerts : on;

  async function change(alerts: boolean) {
    if (!me) return;
    setMe({ ...me, consentAlerts: alerts });
    setError("");
    const res = await fetch("/api/consent", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ alerts }),
      keepalive: true, // still sent if they leave the page straight away
    }).catch(() => null);
    if (!res?.ok) {
      setMe({ ...me, consentAlerts: !alerts });
      setError("That was not saved. Try again.");
    }
  }

  return (
    <div className="saved-alerts">
      <label className="check">
        <input type="checkbox" checked={checked} disabled={!me} onChange={(e) => change(e.target.checked)} />
        <span>Send me price and possession alerts.</span>
      </label>
      <p className="small muted">
        {checked
          ? "Alerts are on. We message you on WhatsApp when the price or possession date of a saved project changes."
          : "Alerts are off. You will not get a message when a saved project changes."}
      </p>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
