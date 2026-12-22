import Link from "next/link";
import { comparisons } from "@/app/compare/[pair]/pairs";
import { filtersFor } from "@/components/NodeListing";
import { allCards } from "@/lib/catalog";
import { PAGE_FILTERS } from "@/lib/filters";
import { km } from "@/lib/geo";
import { allNodes } from "@/lib/nodes";
import { allNodeRates } from "@/lib/rates";
import { stationPages } from "@/lib/stations";

/**
 * Plain links from an area's pages, and its projects', to the pages around them. Each list comes from the function
 * lib/page-index.ts uses, so nothing here leads to a 404.
 */
export async function AreaLinks({ node, filter }: { node: { slug: string; name: string }; filter?: string }) {
  const home = `/navi-mumbai/${node.slug}`;
  const [filters, cards, nodes, rates, stations, pairs] = await Promise.all([
    filtersFor(node.slug), allCards(), allNodes(), allNodeRates(), stationPages(), comparisons(),
  ]);
  const here = nodes.find((n) => n.slug === node.slug);
  // An area with nothing in it yet is not worth sending anyone to.
  const near = nodes.filter((n) => n.slug !== node.slug && cards.some((c) => c.node === n.slug));
  if (here) near.sort((a, b) => km(here, a) - km(here, b));
  const lists = [
    {
      title: `More in ${node.name}`,
      links: [
        ...filters.filter((f) => f !== filter).map((f) => ({ path: `${home}/${f}`, name: `${PAGE_FILTERS[f].label} in ${node.name}` })),
        ...(rates.some((r) => r.node.slug === node.slug) ? [{ path: `${home}/property-rates`, name: `${node.name} property rates` }] : []),
      ],
    },
    {
      title: "Near a station",
      links: stations.filter((s) => s.projects.some((c) => c.node === node.slug)).map((s) => ({ path: `/navi-mumbai/near/${s.slug}`, name: `Projects near ${s.name} station` })),
    },
    {
      title: "Nearby areas",
      links: [
        ...near.slice(0, 8).map((n) => ({ path: `/navi-mumbai/${n.slug}`, name: `New projects in ${n.name}` })),
        ...pairs.flatMap((c) => (c.kind === "areas" && c.sides.some((s) => s.node.slug === node.slug)
          ? [{ path: `/compare/${c.slug}`, name: `${c.sides[0].node.name} or ${c.sides[1].node.name}` }] : [])),
      ],
    },
  ].filter((l) => l.links.length > 0);
  if (!lists.length) return null;
  return (
    <section className="section">
      {lists.map((l, i) => (
        <div key={l.title} style={i ? { marginTop: "1.5rem" } : undefined}>
          <h2>{l.title}</h2>
          <ul className="links">{l.links.map((x) => <li key={x.path}><Link href={x.path}>{x.name}</Link></li>)}</ul>
        </div>
      ))}
    </section>
  );
}
