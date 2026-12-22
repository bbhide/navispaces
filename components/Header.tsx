"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "./Auth";
import { useSavedSlugs } from "./SaveButton";

/** The areas in the menu. The layout may pass others; there is no room for every node here. */
const AREAS = [{ slug: "panvel", name: "Panvel" }, { slug: "kharghar", name: "Kharghar" }, { slug: "ulwe", name: "Ulwe" }];

export function Header({ name, areas = AREAS }: { name: string; areas?: { slug: string; name: string }[] }) {
  return (
    <header className="head">
      <Link href="/" className="wordmark">
        <Image src="/brand/logo-light.svg" alt={name} width={153} height={34} unoptimized />
      </Link>
      <nav aria-label="Main">
        <Link href="/">Map</Link>
        {areas.map((a) => <Link key={a.slug} href={`/navi-mumbai/${a.slug}`}>{a.name}</Link>)}
        <Link href="/compare">Compare</Link>
        <SavedLink />
      </nav>
      <Account />
    </header>
  );
}

/** The count shows only when signed in. */
function SavedLink() {
  const saved = useSavedSlugs();
  return <Link href="/saved">Saved{saved?.length ? ` (${saved.length})` : ""}</Link>;
}

function Account() {
  const { me, ready, openLogin, setMe } = useAuth();
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);

  if (!ready) return <span style={{ width: 84 }} />;
  if (!me) return <button className="btn btn-small" onClick={openLogin}>Sign in</button>;

  const post = (url: string, body?: unknown) =>
    fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });

  async function setConsent(next: { contact: boolean; alerts: boolean }) {
    setMe({ ...me!, consentContact: next.contact, consentAlerts: next.alerts });
    await post("/api/consent", next);
  }

  return (
    <div className="account" ref={box}>
      <button className="btn btn-small" aria-expanded={open} onClick={() => { setOpen(!open); setConfirm(false); }}>{me.phone}</button>
      {open && (
        <div className="account-menu">
          <p><b>How we may contact you</b></p>
          <label className="check">
            <input type="checkbox" checked={me.consentContact} onChange={(e) => setConsent({ contact: e.target.checked, alerts: me.consentAlerts })} />
            <span>Call or WhatsApp me about projects I view.</span>
          </label>
          <label className="check">
            <input type="checkbox" checked={me.consentAlerts} onChange={(e) => setConsent({ contact: me.consentContact, alerts: e.target.checked })} />
            <span>Send me price and possession alerts.</span>
          </label>
          <div style={{ display: "flex", gap: "0.6rem", marginTop: "0.9rem", flexWrap: "wrap" }}>
            <button className="btn btn-quiet btn-small" onClick={async () => { await post("/api/logout"); setMe(null); setOpen(false); }}>Sign out</button>
            {confirm ? (
              <button className="btn btn-small" style={{ background: "var(--red)", borderColor: "var(--red)" }} onClick={async () => { await post("/api/me/delete"); setMe(null); setOpen(false); }}>
                Yes, delete everything
              </button>
            ) : (
              <button className="btn btn-quiet btn-small" onClick={() => setConfirm(true)}>Delete my data</button>
            )}
          </div>
          {confirm && <p className="small muted" style={{ margin: "0.6rem 0 0" }}>This removes your number, your consent record and your viewing history. It cannot be undone.</p>}
        </div>
      )}
    </div>
  );
}
