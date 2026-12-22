"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { changeConsent, leave } from "./account";
import { useAuth } from "./Auth";
import { useSavedSlugs } from "./SaveButton";
import { SiteLink } from "./SiteLink";

/** The areas in the menu. The layout may pass others; there is no room for every node here. */
const AREAS = [{ slug: "panvel", name: "Panvel" }, { slug: "kharghar", name: "Kharghar" }, { slug: "ulwe", name: "Ulwe" }];

export function Header({ name, areas = AREAS }: { name: string; areas?: { slug: string; name: string }[] }) {
  return (
    <header className="head">
      <SiteLink href="/" className="wordmark">
        <Image src="/brand/logo-light.svg" alt={name} width={153} height={34} unoptimized />
      </SiteLink>
      <nav aria-label="Main">
        <SiteLink href="/">Map</SiteLink>
        {areas.map((a) => <SiteLink key={a.slug} href={`/navi-mumbai/${a.slug}`}>{a.name}</SiteLink>)}
        <SiteLink href="/compare">Compare</SiteLink>
        <SavedLink />
      </nav>
      <Account />
    </header>
  );
}

/** The count shows only when signed in. */
function SavedLink() {
  const saved = useSavedSlugs();
  return <SiteLink href="/saved">Saved{saved?.length ? ` (${saved.length})` : ""}</SiteLink>;
}

function Account() {
  const { me, ready, openLogin, setMe } = useAuth();
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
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

  /** One request at a time, so a reply cannot undo a later choice. */
  async function run(work: () => Promise<string>): Promise<boolean> {
    setBusy(true);
    setError("");
    const problem = await work();
    setError(problem);
    setBusy(false);
    return !problem;
  }
  const choose = (change: { contact: boolean } | { alerts: boolean }) => run(() => changeConsent(me, change, setMe));
  const go = async (how: "logout" | "delete") => {
    if (await run(() => leave(how, setMe))) setOpen(false);
  };

  return (
    <div className="account" ref={box}>
      <button className="btn btn-small" aria-expanded={open} onClick={() => { setOpen(!open); setConfirm(false); setError(""); }}>{me.phone}</button>
      {open && (
        <div className="account-menu">
          <p><b>How we may contact you</b></p>
          <label className="check">
            <input type="checkbox" checked={me.consentContact} disabled={busy} onChange={(e) => choose({ contact: e.target.checked })} />
            <span>Call or WhatsApp me about projects I view.</span>
          </label>
          <label className="check">
            <input type="checkbox" checked={me.consentAlerts} disabled={busy} onChange={(e) => choose({ alerts: e.target.checked })} />
            <span>Send me price and possession alerts.</span>
          </label>
          <div style={{ display: "flex", gap: "0.6rem", marginTop: "0.9rem", flexWrap: "wrap" }}>
            <button className="btn btn-quiet btn-small" disabled={busy} onClick={() => go("logout")}>Sign out</button>
            {confirm ? (
              <button className="btn btn-small" style={{ background: "var(--red)", borderColor: "var(--red)" }} disabled={busy} onClick={() => go("delete")}>
                Yes, delete everything
              </button>
            ) : (
              <button className="btn btn-quiet btn-small" onClick={() => setConfirm(true)}>Delete my data</button>
            )}
          </div>
          {confirm && <p className="small muted" style={{ margin: "0.6rem 0 0" }}>This removes your number, your consent record and your viewing history. It cannot be undone.</p>}
          {error && <p className="error" role="alert">{error}</p>}
        </div>
      )}
    </div>
  );
}
