import Link from "next/link";
import { Footer } from "@/components/Footer";
import { breadcrumbs, jsonLd } from "@/lib/seo";
import { SITE } from "@/lib/site";
import "./pages.css";

export type Trail = { name: string; path: string }[];

/** The frame of the hub, rate, station, developer, comparison, tool and data pages: breadcrumbs, body, footer. */
export function PageFrame({ trail, children }: { trail: Trail; children: React.ReactNode }) {
  return (
    <>
      <main className="page info-page">
        <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd(breadcrumbs(trail))} />
        <nav className="crumbs" aria-label="Breadcrumb">
          {trail.slice(0, -1).map((c) => (
            <span key={c.path}><Link href={c.path}>{c.name}</Link> / </span>
          ))}
          {trail.at(-1)!.name}
        </nav>
        {children}
      </main>
      <Footer />
    </>
  );
}

export const HUB: Trail = [{ name: "Home", path: "/" }, { name: "Navi Mumbai", path: "/navi-mumbai" }];

export function itemList(name: string, items: { name: string; path: string }[]) {
  return {
    "@context": "https://schema.org", "@type": "ItemList", name, numberOfItems: items.length,
    itemListElement: items.map((it, i) => ({ "@type": "ListItem", position: i + 1, name: it.name, url: `${SITE.url}${it.path}` })),
  };
}
