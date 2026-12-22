import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { HUB, PageFrame } from "@/app/navi-mumbai/PageFrame";
import { day, month, rupees } from "@/lib/format";
import { nodeRates, type NodeRates } from "@/lib/rates";
import { jsonLd } from "@/lib/seo";
import { SITE } from "@/lib/site";

type Params = { params: Promise<{ node: string }> };

// Built on the first visit and kept, like the area pages. notFound() comes before anything is sent.
export const revalidate = 60;
export function generateStaticParams() {
  return [];
}

/** The one figure for the title: the newest year of the locality series, else the middle asking rate. */
function headline(r: NodeRates) {
  const [before, last] = [r.locality.points.at(-2), r.locality.points.at(-1)];
  const change = before && last && last.year === before.year + 1 ? Math.round((last.rate / before.rate - 1) * 1000) / 10 : null;
  if (last) return { year: last.year, rate: last.rate, change };
  const rate = r.asking?.middle ?? r.registered.at(-1)!.rate;
  return { year: Number((r.asking?.checked ?? r.registered.at(-1)!.quarter).slice(0, 4)), rate, change: null };
}

const moved = (change: number) => (change === 0 ? "unchanged" : `${change > 0 ? "up" : "down"} ${Math.abs(change)}%`);
const quarterName = (ymd: string) => `${month(ymd.slice(0, 7))} quarter`;

function answer(r: NodeRates): string {
  const parts: string[] = [];
  const a = r.asking;
  if (a) {
    parts.push(
      a.low === a.high
        ? `The asking rate in ${r.node.name} is ${rupees(a.low)} per sq ft of carpet, from ${a.count} listed ${a.count === 1 ? "project" : "projects"}, checked ${day(a.checked)}.`
        : `Asking rates in ${r.node.name} run from ${rupees(a.low)} to ${rupees(a.high)} per sq ft of carpet across ${a.count} listed projects, checked ${day(a.checked)}.`,
    );
  }
  const h = headline(r);
  if (r.locality.points.length) {
    parts.push(`The ${r.node.name} locality rate for ${h.year} is ${rupees(h.rate)} per sq ft${h.change === null ? "" : `, ${moved(h.change)} on ${h.year - 1}`}.`);
  } else if (!a) {
    const q = r.registered.at(-1)!;
    parts.push(`The middle registered-sale rate in ${r.node.name} was ${rupees(q.rate)} per sq ft of carpet in the ${quarterName(q.quarter)}, from ${q.sales} sales.`);
  }
  return parts.join(" ");
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const r = await nodeRates((await params).node);
  if (!r) return {};
  const h = headline(r);
  return {
    title: `${r.node.name} Property Rates ${h.year}: ${rupees(h.rate)} per sq ft`,
    description: `${answer(r)} Updated ${day(r.checked)}.`,
    alternates: { canonical: `/navi-mumbai/${r.node.slug}/property-rates` },
  };
}

export default async function RatesPage({ params }: Params) {
  const r = await nodeRates((await params).node);
  if (!r) notFound();
  const home = `/navi-mumbai/${r.node.slug}`;
  const path = `${home}/property-rates`;
  const priced = r.projects.filter((p) => p.ratePerSqft !== null).sort((a, b) => a.ratePerSqft! - b.ratePerSqft!);

  return (
    <PageFrame trail={[...HUB, { name: r.node.name, path: home }, { name: "Property rates", path }]}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={jsonLd({
          "@context": "https://schema.org", "@type": "WebPage", name: `${r.node.name} property rates`,
          url: `${SITE.url}${path}`, dateModified: r.lastModified.toISOString(),
        })}
      />
      <h1>{r.node.name} property rates</h1>
      <p>{answer(r)}</p>

      {r.asking && (
        <>
          <h2>Asking rates now</h2>
          <p>What developers are asking. A registered sale can be at a different price.</p>
          <div className="table-scroll">
            <table>
              <thead><tr><th scope="col">Project</th><th scope="col">Asking rate per sq ft carpet</th><th scope="col">Last checked</th></tr></thead>
              <tbody>
                {priced.map((p) => (
                  <tr key={p.slug}>
                    <th scope="row"><Link href={`/projects/${p.slug}`}>{p.name}</Link></th>
                    <td>{rupees(p.ratePerSqft!)}</td>
                    <td>{day(p.lastChecked)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {r.locality.points.length > 0 && (
        <>
          <h2>Locality rate by year</h2>
          <p>Source: {r.locality.label.replace(/\.$/, "")}.</p>
          <table>
            <thead><tr><th scope="col">Year</th><th scope="col">Rate per sq ft</th></tr></thead>
            <tbody>
              {[...r.locality.points].reverse().map((p) => <tr key={p.year}><th scope="row">{p.year}</th><td>{rupees(p.rate)}</td></tr>)}
            </tbody>
          </table>
        </>
      )}

      {r.registered.length > 0 && (
        <>
          <h2>Registered sales by quarter</h2>
          <p>
            What buyers paid in registered agreements. These are not asking prices. Each figure is the middle of the listed
            projects&rsquo; own middle rates for the quarter, counted once per sale.
          </p>
          <div className="table-scroll">
            <table>
              <thead><tr><th scope="col">Quarter</th><th scope="col">Middle registered rate per sq ft carpet</th><th scope="col">Sales</th><th scope="col">Projects</th></tr></thead>
              <tbody>
                {[...r.registered].reverse().map((q) => (
                  <tr key={q.quarter}><th scope="row">{quarterName(q.quarter)}</th><td>{rupees(q.rate)}</td><td>{q.sales}</td><td>{q.projects}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <h2>How to cite</h2>
      <p>
        <code>{SITE.name}, &ldquo;{r.node.name} property rates&rdquo;, {SITE.url}{path}, data checked {day(r.checked)}.</code>
      </p>
      <p>
        The series is free to reuse under CC BY 4.0: <Link href="/data">download it</Link>. <Link href="/method">How prices are sourced and checked</Link>.
      </p>
      <ul className="links">
        <li><Link href={home}>All projects in {r.node.name}</Link></li>
        <li><Link href="/navi-mumbai">All areas of Navi Mumbai</Link></li>
      </ul>
    </PageFrame>
  );
}
