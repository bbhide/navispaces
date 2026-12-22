"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** Staff pages show buyers' details, so no outside script may run on them. */
export const isStaffPath = (path: string | null) => /^\/(desk|admin)(?=[/?#]|$)/.test(path ?? "");

/**
 * A link that may cross between the public pages and the staff pages. Across that line it is a plain link, so the
 * browser loads the page afresh: moving there inside the app would keep the analytics scripts running.
 */
export function SiteLink({ href, ...rest }: Omit<React.ComponentProps<typeof Link>, "href"> & { href: string }) {
  const crosses = isStaffPath(usePathname()) !== isStaffPath(href);
  if (!crosses) return <Link href={href} {...rest} />;
  return <a href={href} className={rest.className}>{rest.children}</a>;
}
