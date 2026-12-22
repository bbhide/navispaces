import Link from "next/link";
import { allCards } from "@/lib/catalog";
import { MIN_PROJECTS } from "@/lib/filters";
import { breadcrumbs, jsonLd } from "@/lib/seo";

type Trail = { name: string; path: string }[];

/** Where this page sits, for people and for search engines. The last entry is the page itself. */
export function Breadcrumbs({ trail }: { trail: Trail }) {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd(breadcrumbs(trail))} />
      <nav className="crumbs" aria-label="Breadcrumb">
        {trail.slice(0, -1).map((c) => <span key={c.path}><Link href={c.path}>{c.name}</Link> / </span>)}
        <span aria-current="page">{trail.at(-1)?.name}</span>
      </nav>
    </>
  );
}

/** The first steps of a trail. The Navi Mumbai page exists only when there are enough projects for one. */
export async function hubTrail(): Promise<Trail> {
  const home = { name: "Home", path: "/" };
  return (await allCards()).length >= MIN_PROJECTS ? [home, { name: "Navi Mumbai", path: "/navi-mumbai" }] : [home];
}
