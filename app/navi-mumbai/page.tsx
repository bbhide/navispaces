import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { comparisons } from "@/app/compare/[pair]/pairs";
import { CALCULATOR_PATH } from "@/app/tools/stamp-duty-calculator-maharashtra/working";
import { allCards } from "@/lib/catalog";
import { listNames } from "@/lib/compare";
import { developerPages } from "@/lib/developers";
import { MIN_PROJECTS, priceRange } from "@/lib/filters";
import { rupees } from "@/lib/format";
import { allNodes } from "@/lib/nodes";
import { allNodeRates } from "@/lib/rates";
import { jsonLd } from "@/lib/seo";
import { stationPages } from "@/lib/stations";
import { HUB, itemList, PageFrame } from "./PageFrame";

// Rendered per visit from the catalogue held in memory: built with the release, it would hold the build's data.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Property in Navi Mumbai: areas, prices and rates",
  description: "New housing projects in Navi Mumbai by area: how many, the price range and the rate per sq ft.",
  alternates: { canonical: "/navi-mumbai" },
};

export default async function HubPage() {
  const cards = await allCards();
  if (cards.length < MIN_PROJECTS) notFound();
  const [nodes, rates, stations, developers, pairs] = await Promise.all([
    allNodes(), allNodeRates(), stationPages(), developerPages(), comparisons(),
  ]);
  const areas = nodes.map((node) => {
    const here = cards.filter((c) => c.node === node.slug);
    return { node, count: here.length, prices: priceRange(here), rates: rates.find((r) => r.node.slug === node.slug) };
  });
  const listed = areas.filter((a) => a.count > 0);
  const range = priceRange(cards);
  const names = new Map(nodes.map((n) => [n.slug, n.name]));

  return (
    <PageFrame trail={HUB}>
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd(itemList("Areas of Navi Mumbai", areas.map((a) => ({ name: a.node.name, path: `/navi-mumbai/${a.node.slug}` }))))} />
      <h1>Property in Navi Mumbai</h1>
      <p>
        {cards.length} housing projects are listed in {listNames(listed.map((a) => a.node.name))}
        {range && `, with flats priced from ${range}`}.
      </p>
      <div className="table-scroll">
        <table>
          <thead>
            <tr><th scope="col">Area</th><th scope="col">Projects</th><th scope="col">Price range</th><th scope="col">Asking rate per sq ft carpet</th><th scope="col">Rates</th></tr>
          </thead>
          <tbody>
            {areas.map(({ node, count, prices, rates: r }) => (
              <tr key={node.slug}>
                <th scope="row"><Link href={`/navi-mumbai/${node.slug}`}>{node.name}</Link></th>
                <td>{count}</td>
                <td>{prices || "Not known"}</td>
                <td>{r?.asking ? `${rupees(r.asking.low)} to ${rupees(r.asking.high)}` : "Not known"}</td>
                <td>{r ? <Link href={`/navi-mumbai/${node.slug}/property-rates`}>{node.name} property rates</Link> : "Not published"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {stations.length > 0 && (
        <>
          <h2>Near a station</h2>
          <ul className="links">
            {stations.map((s) => <li key={s.slug}><Link href={`/navi-mumbai/near/${s.slug}`}>{s.name} station ({s.projects.length})</Link></li>)}
          </ul>
        </>
      )}
      {developers.length > 0 && (
        <>
          <h2>By developer</h2>
          <ul className="links">
            {developers.map((d) => <li key={d.slug}><Link href={`/developers/${d.slug}`}>{d.name} ({d.projects.length})</Link></li>)}
          </ul>
        </>
      )}
      {pairs.length > 0 && (
        <>
          <h2>Comparisons</h2>
          <ul className="links">
            {pairs.map((c) => (
              <li key={c.slug}>
                <Link href={`/compare/${c.slug}`}>
                  {c.kind === "areas" ? c.sides.map((s) => names.get(s.node.slug)).join(" and ") : c.sides.map((s) => s.card.name).join(" and ")}
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
      <h2>Tools and data</h2>
      <ul className="links">
        <li><Link href={CALCULATOR_PATH}>Stamp duty calculator</Link></li>
        {rates.length > 0 && <li><Link href="/data">Download the rate series</Link></li>}
        <li><Link href="/method">How costs are worked out</Link></li>
      </ul>
    </PageFrame>
  );
}
