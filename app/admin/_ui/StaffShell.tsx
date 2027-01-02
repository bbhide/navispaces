"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { StaffSignOut } from "@/components/StaffSignIn";
import type { Role } from "@/lib/staff";
import { AdminNav, sectionOf } from "./AdminNav";
import { Icon } from "./Icon";
import { hrefWith } from "@/lib/admin/table";
import { Toasts } from "./Toasts";
import { useAway } from "./useAway";

const ROLE: Record<Role, string> = { admin: "Admin", data: "Catalogue", sales: "Sales" };

/** The frame round every staff page, on /admin and /desk alike: the menu at the side, and a bar with the title, a search and who is signed in. */
export function StaffShell({ name, role, signOut, children }: { name: string; role: Role; signOut: boolean; children: ReactNode }) {
  const path = usePathname();
  const section = sectionOf(path);
  // On a narrow screen the menu is a drawer. Remembering the page it was opened on closes it on the next.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === path;
  const close = useCallback(() => setOpenOn(null), []);
  const side = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useAway(open, close, side, button);
  useEffect(() => {
    if (open) side.current?.querySelector<HTMLElement>("button")?.focus();
  }, [open]);
  const catalogue = role !== "sales";

  return (
    <div className="staff" data-clarity-mask="true">
      <a className="staff-skip" href="#staff-main">Skip to main content</a>
      <div className={open ? "side is-open" : "side"} ref={side}>
        <div className="side-top">
          <Image src="/brand/logo-light.svg" alt="NaviSpaces" width={144} height={32} unoptimized />
          <button type="button" className="side-close" aria-label="Close the menu" onClick={() => { close(); button.current?.focus(); }}><Icon name="close" /></button>
        </div>
        {catalogue && <div className="side-find"><Find /></div>}
        <AdminNav role={role} path={path} onGo={close} />
        {/* A plain link: it leaves the staff area, so the page loads afresh. See components/SiteLink.tsx. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <p className="side-foot"><a href="/">Open the public site</a></p>
      </div>
      <div className="staff-body">
        <header className="bar">
          <button ref={button} type="button" className="bar-menu" aria-label="Menu" aria-expanded={open} onClick={() => setOpenOn(open ? null : path)}><Icon name="menu" /></button>
          {section.top ? <h1>{section.name}</h1> : <Link className="bar-title" href={section.href} prefetch={false}>{section.name}</Link>}
          {/* The list of projects has its own search, with the filters. */}
          {catalogue && path !== "/admin/projects" && <div className="bar-find"><Find /></div>}
          <UserMenu name={name} role={role} signOut={signOut} />
        </header>
        <Toasts><main id="staff-main" className="admin-main" tabIndex={-1}>{children}</main></Toasts>
      </div>
    </div>
  );
}

function Find() {
  const router = useRouter();
  function go(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const search = String(new FormData(e.currentTarget).get("search")).trim();
    router.push(hrefWith("/admin/projects", { search }));
  }
  return (
    <form className="find" role="search" action="/admin/projects" onSubmit={go}>
      <Icon name="search" size={18} />
      <input type="search" name="search" aria-label="Find a project" placeholder="Find a project" maxLength={100} />
    </form>
  );
}

function UserMenu({ name, role, signOut }: { name: string; role: Role; signOut: boolean }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useAway(open, close, box, button);
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
  return (
    <div className="user">
      <button ref={button} type="button" className="user-btn" aria-label={`Your account: ${name}`} aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="user-mark" aria-hidden="true">{initials}</span>
        <span className="user-name">{name}</span>
        <Icon name="down" size={16} />
      </button>
      {open && (
        <div className="user-menu" ref={box}>
          <p>Signed in as <b>{name}</b></p>
          <p className="small muted">{ROLE[role]}</p>
          {signOut && <StaffSignOut />}
        </div>
      )}
    </div>
  );
}
