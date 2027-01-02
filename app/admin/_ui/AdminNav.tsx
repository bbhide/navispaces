"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { StaffSignOut } from "@/components/StaffSignIn";

const LINKS = [
  { href: "/admin/projects", name: "Projects" },
  { href: "/admin/spreadsheet", name: "Spreadsheet" },
  { href: "/admin/imports", name: "Imports" },
  { href: "/admin/review", name: "Position review" },
  { href: "/admin/areas", name: "Areas" },
  { href: "/admin/staff", name: "Staff", admin: true },
  { href: "/admin/activity", name: "Activity", admin: true },
];

export function AdminNav({ admin, name, signOut }: { admin: boolean; name: string; signOut: boolean }) {
  const path = usePathname();
  return (
    <nav className="admin-nav" aria-label="Admin">
      <h2>Admin</h2>
      <ul>
        {LINKS.filter((l) => admin || !l.admin).map((l) => (
          <li key={l.href}>
            <Link href={l.href} prefetch={false} aria-current={path === l.href || path.startsWith(`${l.href}/`) ? "page" : undefined}>{l.name}</Link>
          </li>
        ))}
        {admin && <li><Link href="/desk" prefetch={false}>Sales desk</Link></li>}
      </ul>
      <p className="small muted">Signed in as {name}</p>
      {signOut && <StaffSignOut />}
    </nav>
  );
}
