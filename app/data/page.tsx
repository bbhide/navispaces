import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { HUB, PageFrame } from "@/app/navi-mumbai/PageFrame";
import { day } from "@/lib/format";
import { allNodeRates, rateRows } from "@/lib/rates";
import { jsonLd } from "@/lib/seo";
import { SITE } from "@/lib/site";
import { LICENCE } from "./licence";

// Rendered per visit from the catalogue held in memory, never frozen with the build's data.
export const dynamic = "force-dynamic";

const DESCRIPTION = "Rates per sq ft for areas of Navi Mumbai: asking rates, the locality series by year and registered sales by quarter.";

export const metadata: Metadata = {
  title: "Navi Mumbai property rate data: download as CSV or JSON",
  description: DESCRIPTION,
  alternates: { canonical: "/data" },
};

export default async function DataPage() {
  const [areas, rows] = await Promise.all([allNodeRates(), rateRows()]);
  if (!rows.length) notFound();
  const updated = new Date(Math.max(...areas.map((a) => a.lastModified.getTime())));
  const checked = areas.map((a) => a.checked).sort().at(-1)!;
  const files = [
    { format: "CSV", type: "text/csv", path: "/data/navi-mumbai-rates.csv" },
    { format: "JSON", type: "application/json", path: "/data/navi-mumbai-rates.json" },
  ];
  return (
    <PageFrame trail={[...HUB, { name: "Data", path: "/data" }]}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={jsonLd({
          "@context": "https://schema.org", "@type": "Dataset", name: "Navi Mumbai property rates by area", description: DESCRIPTION,
          url: `${SITE.url}/data`, license: LICENCE.url, isAccessibleForFree: true, dateModified: updated.toISOString(),
          creator: { "@type": "Organization", name: SITE.name, url: SITE.url },
          spatialCoverage: "Navi Mumbai, Maharashtra, India",
          variableMeasured: "Rate in rupees per sq ft of carpet area",
          distribution: files.map((f) => ({ "@type": "DataDownload", encodingFormat: f.type, contentUrl: `${SITE.url}${f.path}` })),
        })}
      />
      <h1>Navi Mumbai property rate data</h1>
      <p>
        {rows.length} rows of rates per sq ft for {areas.length} {areas.length === 1 ? "area" : "areas"} of Navi Mumbai,
        with project data checked up to {day(checked)}. Free to reuse under {LICENCE.name}.
      </p>
      <ul className="links">
        {files.map((f) => <li key={f.path}><a href={f.path}>Download {f.format}</a></li>)}
      </ul>
      <h2>What is in it</h2>
      <table>
        <thead><tr><th scope="col">Column</th><th scope="col">Meaning</th></tr></thead>
        <tbody>
          <tr><th scope="row">area_slug, area</th><td>The area.</td></tr>
          <tr>
            <th scope="row">measure</th>
            <td>
              asking_lowest, asking_middle and asking_highest are what listed projects ask now. locality is the area&rsquo;s
              series by year. registered_middle is what buyers paid, from registered agreements.
            </td>
          </tr>
          <tr><th scope="row">period</th><td>A year, the first day of a quarter, or for asking rates the date last checked.</td></tr>
          <tr><th scope="row">rate_per_sqft_carpet</th><td>Rupees per sq ft of carpet area.</td></tr>
          <tr><th scope="row">count, count_of</th><td>Projects behind an asking rate, or sales behind a registered one.</td></tr>
          <tr><th scope="row">source</th><td>Where the figure comes from. Read it before reusing a figure.</td></tr>
        </tbody>
      </table>
      <h2>Licence</h2>
      <p>
        This series is published under <a href={LICENCE.url} rel="license">Creative Commons Attribution 4.0 International ({LICENCE.name})</a>.
        You may copy and adapt it, including commercially, if you credit {SITE.name} with a link to {SITE.url}/data.
      </p>
      <h2>Areas</h2>
      <ul className="links">
        {areas.map((a) => <li key={a.node.slug}><Link href={`/navi-mumbai/${a.node.slug}/property-rates`}>{a.node.name} property rates</Link></li>)}
      </ul>
    </PageFrame>
  );
}
