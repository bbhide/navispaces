"use client";

import { useState } from "react";
import { gaEvent } from "@/lib/track";
import { useAuth } from "./Auth";

export function Contact({ slug, name, whatsapp }: { slug: string; name: string; whatsapp: string }) {
  const { requireLogin, setMe } = useAuth();
  const [sent, setSent] = useState<"" | "call" | "whatsapp" | "expired" | "error">("");

  function ask(channel: "call" | "whatsapp") {
    requireLogin(channel === "call" ? "A call back" : "A WhatsApp chat", async () => {
      const res = await fetch("/api/callback", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ slug, channel }) }).catch(() => null);
      // The sign-in ran out while the page was open. Forget it here too, so the next press asks for the number.
      if (res?.status === 401) setMe(null);
      setSent(res?.ok ? channel : res?.status === 401 ? "expired" : "error");
      if (res?.ok) gaEvent("generate_lead", { lead_source: channel, project: slug });
      if (res?.ok && channel === "whatsapp" && whatsapp) {
        window.open(`https://wa.me/${whatsapp}?text=${encodeURIComponent(`I would like details of ${name}.`)}`, "_blank", "noopener");
      }
    });
  }

  return (
    <div className="contact">
      <div>
        <h2>Talk to someone about {name}</h2>
        {/* In the page from the start: a status that arrives with its words is often not read out. */}
        <div role="status">
          {sent === "call" && <p className="done">Call back requested. We will ring the number you signed in with.</p>}
          {sent === "whatsapp" && <p className="done">WhatsApp request sent. We will message the number you signed in with.</p>}
        </div>
        {sent === "expired" && <p className="done" role="alert">Your sign-in has expired. Press the button again to sign in and ask.</p>}
        {sent === "error" && <p className="done" role="alert">The request did not go through. Try again.</p>}
        {!sent && <p>One request, one conversation. We do not pass your number to developers or other agents.</p>}
      </div>
      <div className="contact-actions">
        <button className="btn" onClick={() => ask("call")}>Request a call back</button>
        <button className="btn btn-quiet" onClick={() => ask("whatsapp")}>Chat on WhatsApp</button>
      </div>
    </div>
  );
}
