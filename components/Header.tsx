"use client";

import Image from "next/image";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { changeConsent, leave } from "./account";
import { useAuth } from "./Auth";
import { useSavedSlugs } from "./SaveButton";
import { isStaffPath, SiteLink } from "./SiteLink";

/** The areas in the menu. The layout may pass others; there is no room for every node here. */
const AREAS = [{ slug: "panvel", name: "Panvel" }, { slug: "kharghar", name: "Kharghar" }, { slug: "ulwe", name: "Ulwe" }];

interface Props { name: string; areas?: { slug: string; name: string }[] }

/** Staff pages have a frame of their own (app/admin/_ui/StaffShell.tsx), so the public header stays off them. */
export function Header(props: Props) {
  return isStaffPath(usePathname()) ? null : <PublicHeader {...props} />;
}

function PublicHeader({ name, areas = AREAS }: Props) {
  // On a narrow screen the links are behind a button. Remembering the page it was opened on closes it on the next.
  const path = usePathname();
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === path;
  const head = useRef<HTMLElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => !head.current?.contains(e.target as Node) && setOpenOn(null);
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpenOn(null);
      button.current?.focus();
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("focusin", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("focusin", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  return (
    <header className="head" ref={head}>
      <SiteLink href="/" className="wordmark">
        <Image src="/brand/logo-light.svg" alt={name} width={153} height={34} unoptimized />
      </SiteLink>
      <button
        ref={button} type="button" className="btn btn-small menu-btn" aria-label="Menu" aria-controls="main-menu"
        aria-expanded={open} onClick={() => setOpenOn(open ? null : path)}
      >
        <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M2 5h16M2 10h16M2 15h16" stroke="currentColor" strokeWidth="2" /></svg>
      </button>
      <nav id="main-menu" aria-label="Main" className={open ? "is-open" : undefined} onClick={() => setOpenOn(null)}>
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
    const away = (e: Event) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // Focus was inside the menu that is about to go, so it returns to the button that opened it.
      if (box.current?.contains(document.activeElement)) box.current.querySelector("button")?.focus();
      setOpen(false);
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("focusin", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("focusin", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  if (!ready) return <span style={{ width: 84 }} />;
  if (!me) return <button className="btn btn-small" data-account-button="" onClick={openLogin}>Sign in</button>;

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
      <button className="btn btn-small" data-account-button="" aria-expanded={open} onClick={() => { setOpen(!open); setConfirm(false); setError(""); }}>{me.phone}</button>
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
