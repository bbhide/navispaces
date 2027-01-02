"use client";

import Link from "next/link";
import type { Role } from "@/lib/staff";
import { Icon, type IconName } from "./Icon";

interface Item { href: string; name: string; icon: IconName; roles: Role[] }

const CATALOGUE: Role[] = ["admin", "data"];
const GROUPS: { name: string; items: Item[] }[] = [
  { name: "Catalogue", items: [
    { href: "/admin", name: "Dashboard", icon: "dashboard", roles: CATALOGUE },
    { href: "/admin/projects", name: "Projects", icon: "projects", roles: CATALOGUE },
    { href: "/admin/areas", name: "Areas", icon: "areas", roles: CATALOGUE },
    { href: "/admin/review", name: "Position review", icon: "review", roles: CATALOGUE },
  ] },
  { name: "Data", items: [
    { href: "/admin/spreadsheet", name: "Spreadsheet", icon: "sheet", roles: CATALOGUE },
    { href: "/admin/imports", name: "Imports", icon: "imports", roles: CATALOGUE },
  ] },
  { name: "People", items: [
    { href: "/desk", name: "Sales desk", icon: "desk", roles: ["admin", "sales"] },
    { href: "/admin/staff", name: "Staff", icon: "staff", roles: ["admin"] },
    { href: "/admin/activity", name: "Activity", icon: "activity", roles: ["admin"] },
  ] },
];
const ITEMS = GROUPS.flatMap((g) => g.items);

/** The part of the staff area a page is in, and whether the page is that part's own first page. */
export function sectionOf(path: string): { href: string; name: string; top: boolean } {
  const item = ITEMS.filter((i) => path === i.href || path.startsWith(`${i.href}/`)).sort((a, b) => b.href.length - a.href.length)[0] ?? ITEMS[0];
  return { href: item.href, name: item.name, top: path === item.href };
}

export function AdminNav({ role, path, onGo }: { role: Role; path: string; onGo: () => void }) {
  const here = sectionOf(path).href;
  return (
    <nav className="side-nav" aria-label="Staff area">
      {GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => i.roles.includes(role)) })).filter((g) => g.items.length).map((g) => (
        <div key={g.name}>
          <h2 id={`nav-${g.name}`}>{g.name}</h2>
          <ul aria-labelledby={`nav-${g.name}`}>
            {g.items.map((i) => (
              <li key={i.href}>
                <Link href={i.href} prefetch={false} aria-current={i.href === here ? "page" : undefined} onClick={onGo}><Icon name={i.icon} />{i.name}</Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}
