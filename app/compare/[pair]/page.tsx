import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { HUB, itemList, PageFrame } from "@/app/navi-mumbai/PageFrame";
import { cardPrice, possessionText } from "@/lib/filters";
import { bhkList, day, distance, month, rupees } from "@/lib/format";
import { credit } from "@/lib/publish";
import { allNodeRates } from "@/lib/rates";
import { jsonLd } from "@/lib/seo";
import { areaFacts, findComparison, type Comparison } from "./pairs";

type Params = { params: Promise<{ pair: string }> };

export const revalidate = 60;
export function generateStaticParams() {
  return [];
}

const names = (c: Comparison): [string, string] =>
  c.kind === "areas" ? [c.sides[0].node.name, c.sides[1].node.name] : [c.sides[0].card.name, c.sides[1].card.name];

function answer(c: Comparison): string {
  if (c.kind === "areas") {
    return c.sides
      .map((s) => {
        const f = areaFacts(s);
        return `${s.node.name} has ${f.count} listed projects${f.prices && `, priced ${f.prices}`}.`;
      })
      .join(" ");
  }
  return c.sides
    .map(({ card }) => `${card.name}${card.developer ? ` by ${card.developer}` : ""} is in ${card.nodeName}${cardPrice(card) ? `, priced ${cardPrice(card)}` : ""}. ${possessionText(card.status, card.possession)}.`)
    .join(" ");
}

async function rows(c: Comparison): Promise<{ label: string; values: [React.ReactNode, React.ReactNode] }[]> {
  const rates = c.kind === "areas" ? await allNodeRates() : [];
  const both = <T,>(sides: [T, T], label: string, value: (s: T) => React.ReactNode) =>
    ({ label, values: [value(sides[0]), value(sides[1])] as [React.ReactNode, React.ReactNode] });
  if (c.kind === "areas") {
    const facts = [areaFacts(c.sides[0]), areaFacts(c.sides[1])] as [ReturnType<typeof areaFacts>, ReturnType<typeof areaFacts>];
    return [
      both(facts, "Listed projects", (f) => f.count),
      both(facts, "Price range", (f) => f.prices || "Not known"),
      both(facts, "Asking rate per sq ft carpet", (f) => (f.rates ? `${rupees(f.rates.low)} to ${rupees(f.rates.high)} (${f.rates.count} projects)` : "Not known")),
      both(facts, "Ready to move", (f) => f.ready),
      both(facts, "Possession dates of the rest", (f) => (f.possessionFrom ? `${month(f.possessionFrom)} to ${month(f.possessionTo)}` : "None dated")),
      both(facts, "Distance to nearest station, middle project", (f) => (f.stationMiddle === null ? "Not known" : distance(f.stationMiddle))),
      both(facts, "Distance to nearest station, range", (f) => (f.stationNearest === null ? "Not known" : `${distance(f.stationNearest)} to ${distance(f.stationFurthest!)}`)),
      both(facts, "Stations", (f) => f.stations.join(", ") || "Not known"),
      both(c.sides, "Rate page", (s) =>
        rates.some((r) => r.node.slug === s.node.slug) ? <Link href={`/navi-mumbai/${s.node.slug}/property-rates`}>{s.node.name} property rates</Link> : "Not published"),
    ];
  }
  return [
    both(c.sides, "Developer", (s) => credit(s.card)),
    both(c.sides, "Area", (s) => <Link href={`/navi-mumbai/${s.card.node}`}>{s.card.nodeName}</Link>),
    both(c.sides, "Status", (s) => possessionText(s.card.status, s.card.possession)),
    both(c.sides, "Price range", (s) => cardPrice(s.card) ?? "Not listed"),
    both(c.sides, "Asking rate per sq ft carpet", (s) => (s.card.ratePerSqft === null ? "Not listed" : rupees(s.card.ratePerSqft))),
    both(c.sides, "Flat sizes", (s) => (s.card.bhks.length ? bhkList(s.card.bhks) : "Not known")),
    both(c.sides, "Carpet area", (s) => {
      const mix = s.project.configs.length ? s.project.configs : s.project.phases.flatMap((h) => h.unitMix);
      if (!mix.length) return "Not known";
      const areas = mix.map((m) => Math.round(m.carpet));
      return `${Math.min(...areas)} to ${Math.max(...areas)} sq ft`;
    }),
    both(c.sides, "Towers", (s) => s.card.towers || "Not known"),
    both(c.sides, "Nearest station", (s) => (s.card.station ? `${s.card.station.name}, ${distance(s.card.station.km)}` : "Not known")),
    both(c.sides, "MahaRERA number", (s) => s.project.phases.map((h) => h.reraNo).filter(Boolean).join(", ") || "Not known"),
    both(c.sides, "Last checked", (s) => day(s.card.lastChecked)),
  ];
}

async function load(params: Params["params"]) {
  const found = await findComparison((await params).pair);
  if (!found) return null;
  if ("movedTo" in found) permanentRedirect(found.movedTo);
  return found.comparison;
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const c = await load(params);
  if (!c) return {};
  const [a, b] = names(c);
  return {
    title: `${a} vs ${b}: Price, Carpet Area and Possession Compared`,
    description: answer(c),
    alternates: { canonical: `/compare/${c.slug}` },
  };
}

export default async function PairPage({ params }: Params) {
  const c = await load(params);
  if (!c) notFound();
  const [a, b] = names(c);
  const paths = c.kind === "areas"
    ? c.sides.map((s) => `/navi-mumbai/${s.node.slug}`)
    : c.sides.map((s) => `/projects/${s.card.slug}`);
  const table = await rows(c);
  return (
    <PageFrame trail={[...HUB, { name: `${a} and ${b}`, path: `/compare/${c.slug}` }]}>
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd(itemList(`${a} and ${b}`, [{ name: a, path: paths[0] }, { name: b, path: paths[1] }]))} />
      <h1>{a} vs {b}</h1>
      <p>{answer(c)}</p>
      <div className="table-scroll">
        <table>
          <thead>
            <tr><th scope="col">Fact</th><th scope="col"><Link href={paths[0]}>{a}</Link></th><th scope="col"><Link href={paths[1]}>{b}</Link></th></tr>
          </thead>
          <tbody>
            {table.map((r) => (
              <tr key={r.label}><th scope="row">{r.label}</th><td>{r.values[0]}</td><td>{r.values[1]}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>Asking prices are what developers ask. Station distances are straight lines. <Link href="/method">How prices are sourced and checked</Link>.</p>
    </PageFrame>
  );
}
