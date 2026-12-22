import Link from "next/link";
import { Footer } from "@/components/Footer";
import { Search } from "@/components/Search";
import { allCards, localityTrend, NODES } from "@/lib/catalog";
import { MIN_PROJECTS, PAGE_FILTERS, priceRange, stateFor } from "@/lib/filters";
import { price } from "@/lib/format";
import { breadcrumbs, jsonLd } from "@/lib/seo";
import { SITE } from "@/lib/site";
import type { Card, NodeKey } from "@/lib/types";

/** Which filtered pages exist for a node: only those with enough projects to be worth a page. */
export function filtersFor(node: NodeKey): string[] {
  const cards = allCards().filter((c) => c.node === node);
  return Object.entries(PAGE_FILTERS).filter(([, f]) => cards.filter(f.test).length >= MIN_PROJECTS).map(([key]) => key);
}

export function listingFor(node: NodeKey, filter?: string) {
  const nodeName = NODES[node].name;
  const cards = allCards().filter((c) => c.node === node);
  const shown = filter ? cards.filter(PAGE_FILTERS[filter].test) : cards;
  const what = filter ? PAGE_FILTERS[filter].label : "New projects";
  const heading = `${what} in ${nodeName}`;
  const range = priceRange(shown);
  return {
    nodeName, cards, shown, heading,
    title: `${heading}: ${shown.length} projects, ${range}`,
    description: `${shown.length} ${what.toLowerCase()} in ${nodeName}, Navi Mumbai, priced ${range}. See each on the map with all-in cost, possession date and distance to the station.`,
    path: `/navi-mumbai/${node}${filter ? `/${filter}` : ""}`,
  };
}

function avgRate(cards: Card[]) {
  return Math.round(cards.reduce((s, c) => s + c.ratePerSqft, 0) / cards.length / 10) * 10;
}

export function NodeListing({ node, filter }: { node: NodeKey; filter?: string }) {
  const l = listingFor(node, filter);
  const trend = localityTrend(node).points;
  const first = trend[0], last = trend[trend.length - 1];
  const stations = [...new Set(l.shown.map((c) => c.station?.name).filter(Boolean))];
  const ready = l.shown.filter((c) => c.status === "ready").length;
  const trail = [{ name: "Navi Mumbai", path: "/" }, { name: l.nodeName, path: `/navi-mumbai/${node}` }];
  if (filter) trail.push({ name: PAGE_FILTERS[filter].label, path: l.path });
  const itemList = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: l.heading,
    numberOfItems: l.shown.length,
    itemListElement: l.shown.map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.name, url: `${SITE.url}/projects/${c.slug}` })),
  };

  return (
    <>
      <main className="page">
        <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd(breadcrumbs(trail))} />
        <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd(itemList)} />
        <nav className="crumbs" aria-label="Breadcrumb">
          <Link href="/">Navi Mumbai</Link> / {filter ? <><Link href={`/navi-mumbai/${node}`}>{l.nodeName}</Link> / {PAGE_FILTERS[filter].label}</> : l.nodeName}
        </nav>
        <div className="node-head">
          <h1>{filter ? `${PAGE_FILTERS[filter].label} in ` : "New projects in "}<span className="board">{l.nodeName}</span></h1>
          <p>
            {l.shown.length} projects priced {priceRange(l.shown)}, at an average of ₹{avgRate(l.shown).toLocaleString("en-IN")} per sq ft.{" "}
            {ready > 0 ? `${ready} ${ready === 1 ? "is" : "are"} ready to move into. ` : ""}
            {stations.length > 0 && `Nearest stations: ${stations.join(", ")}. `}
            The {l.nodeName} locality rate moved from ₹{first.rate.toLocaleString("en-IN")} to ₹{last.rate.toLocaleString("en-IN")} per sq ft
            between {first.year} and {last.year} (sample series).
          </p>
          <ul className="links" aria-label={`Narrow down ${l.nodeName}`}>
            <li><Link href={`/navi-mumbai/${node}`} aria-current={filter ? undefined : "page"}>All projects</Link></li>
            {filtersFor(node).map((key) => (
              <li key={key}><Link href={`/navi-mumbai/${node}/${key}`} aria-current={filter === key ? "page" : undefined}>{PAGE_FILTERS[key].label}</Link></li>
            ))}
          </ul>
        </div>
        <Search key={l.path} cards={l.cards} initial={stateFor(node, filter)} heading={`${l.nodeName} on the map`} lockNode embedded />
        <section className="section" style={{ marginTop: "2rem" }}>
          <h2>Projects on this page</h2>
          <ul className="links">
            {l.shown.map((c) => <li key={c.slug}><Link href={`/projects/${c.slug}`}>{c.name}, from {price(c.priceMin)}</Link></li>)}
          </ul>
        </section>
      </main>
      <Footer />
    </>
  );
}
