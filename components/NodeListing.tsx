import type { Metadata } from "next";
import Link from "next/link";
import { Footer } from "@/components/Footer";
import { Pager } from "@/components/Pager";
import { Search } from "@/components/Search";
import { allCards, localityTrend } from "@/lib/catalog";
import { cardPrice, MIN_PROJECTS, PAGE_FILTERS, PAGE_SIZE, pageHref, pageOf, priceRange, stateFor } from "@/lib/filters";
import { price } from "@/lib/format";
import { getNode } from "@/lib/nodes";
import { breadcrumbs, jsonLd } from "@/lib/seo";
import { SITE } from "@/lib/site";
import type { Card } from "@/lib/types";

/** Which filtered pages exist for a node: only those with enough projects to be worth a page. */
export async function filtersFor(node: string): Promise<string[]> {
  const cards = (await allCards()).filter((c) => c.node === node);
  return Object.entries(PAGE_FILTERS).filter(([, f]) => cards.filter(f.test).length >= MIN_PROJECTS).map(([key]) => key);
}

/** Everything a node or filter page shows, or null when that address should be a 404. */
export async function listingFor(slug: string, filter?: string, page = 1) {
  const node = await getNode(slug);
  if (!node) return null;
  const filters = await filtersFor(slug);
  if (filter !== undefined && !filters.includes(filter)) return null;
  const cards = (await allCards()).filter((c) => c.node === slug);
  const shown = filter ? cards.filter(PAGE_FILTERS[filter].test) : cards;
  const part = pageOf(shown, page);
  if (!part) return null;
  const what = filter ? PAGE_FILTERS[filter].label : "New projects";
  const heading = `${what} in ${node.name}`;
  const range = priceRange(shown);
  const count = `${shown.length} ${shown.length === 1 ? "project" : "projects"}`;
  return {
    node, filter, filters, shown, part, heading, range,
    title: `${heading}: ${count}${range && `, ${range}`}${page > 1 ? `, page ${page}` : ""}`,
    description: `${shown.length} ${what.toLowerCase()} in ${node.name}, Navi Mumbai${range && `, priced ${range}`}. See each on the map with all-in cost, possession date and distance to the station.`,
    path: `/navi-mumbai/${slug}${filter ? `/${filter}` : ""}`,
  };
}

export async function listingMetadata(slug: string, filter?: string, page = 1): Promise<Metadata> {
  const l = await listingFor(slug, filter, page);
  if (!l) return {};
  return {
    title: l.title,
    description: l.description,
    alternates: { canonical: pageHref(l.path, page) },
    // A node with nothing in it yet is a thin page.
    ...(l.shown.length === 0 && { robots: { index: false } }),
  };
}

function avgRate(cards: Card[]): number | null {
  const rates = cards.map((c) => c.ratePerSqft).filter((r): r is number => r !== null);
  return rates.length ? Math.round(rates.reduce((s, r) => s + r, 0) / rates.length / 10) * 10 : null;
}

export async function NodeListing({ listing: l }: { listing: NonNullable<Awaited<ReturnType<typeof listingFor>>> }) {
  const { node, filter, part } = l;
  const home = `/navi-mumbai/${node.slug}`;
  const trend = await localityTrend(node.slug);
  const first = trend.points.at(0), last = trend.points.at(-1);
  const stations = [...new Set(l.shown.map((c) => c.station?.name).filter(Boolean))].slice(0, 6);
  const ready = l.shown.filter((c) => c.status === "ready").length;
  const avg = avgRate(l.shown);
  const trail = [{ name: "Navi Mumbai", path: "/" }, { name: node.name, path: home }];
  if (filter) trail.push({ name: PAGE_FILTERS[filter].label, path: l.path });
  const itemList = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: l.heading,
    numberOfItems: l.shown.length,
    itemListElement: part.items.map((c, i) => ({
      "@type": "ListItem", position: (part.page - 1) * PAGE_SIZE + i + 1, name: c.name, url: `${SITE.url}/projects/${c.slug}`,
    })),
  };

  return (
    <>
      <main className="page">
        <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd(breadcrumbs(trail))} />
        <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd(itemList)} />
        <nav className="crumbs" aria-label="Breadcrumb">
          <Link href="/">Navi Mumbai</Link> / {filter ? <><Link href={home}>{node.name}</Link> / {PAGE_FILTERS[filter].label}</> : node.name}
        </nav>
        <div className="node-head">
          <h1>{filter ? `${PAGE_FILTERS[filter].label} in ` : "New projects in "}<span className="board">{node.name}</span></h1>
          <p>
            {l.shown.length === 0 && "No projects are listed here yet. "}
            {l.shown.length > 0 && `${l.shown.length} ${l.shown.length === 1 ? "project" : "projects"}${l.range && ` priced ${l.range}`}${avg ? `, at an average of ₹${avg.toLocaleString("en-IN")} per sq ft` : ""}. `}
            {ready > 0 ? `${ready} ${ready === 1 ? "is" : "are"} ready to move into. ` : ""}
            {stations.length > 0 && `Nearest stations: ${stations.join(", ")}. `}
            {first && last && first !== last && `The ${node.name} locality rate moved from ₹${first.rate.toLocaleString("en-IN")} to ₹${last.rate.toLocaleString("en-IN")} per sq ft between ${first.year} and ${last.year} (${trend.label.replace(/\.$/, "")}).`}
          </p>
          <ul className="links" aria-label={`Narrow down ${node.name}`}>
            <li><Link href={home} aria-current={filter ? undefined : "page"}>All projects</Link></li>
            {l.filters.map((key) => (
              <li key={key}><Link href={`${home}/${key}`} aria-current={filter === key ? "page" : undefined}>{PAGE_FILTERS[key].label}</Link></li>
            ))}
          </ul>
        </div>
        <Search
          key={`${l.path} ${part.page}`} cards={part.items} total={l.shown.length} range={l.range} path={l.path} page={part.page} pages={part.pages}
          initial={stateFor(node.slug, filter)} heading={`${node.name} on the map`} lockNode embedded
        />
        {part.items.length > 0 && (
          <section className="section" style={{ marginTop: "2rem" }}>
            <h2>Projects on this page</h2>
            <ul className="links">
              {part.items.map((c) => <li key={c.slug}><Link href={`/projects/${c.slug}`}>{c.name}{cardPrice(c) && `, from ${price(c.priceMin!)}`}</Link></li>)}
            </ul>
            <Pager path={l.path} page={part.page} pages={part.pages} className="pager-section" />
          </section>
        )}
      </main>
      <Footer />
    </>
  );
}
