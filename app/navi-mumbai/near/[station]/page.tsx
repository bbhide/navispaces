import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { HUB, itemList, PageFrame } from "@/app/navi-mumbai/PageFrame";
import { cardPrice, possessionText, priceRange } from "@/lib/filters";
import { distance } from "@/lib/format";
import { credit } from "@/lib/publish";
import { jsonLd } from "@/lib/seo";
import { STATION_KM, stationPage, type StationPage } from "@/lib/stations";

type Params = { params: Promise<{ station: string }> };

export const revalidate = 60;
export function generateStaticParams() {
  return [];
}

function answer(s: StationPage): string {
  const range = priceRange(s.projects);
  const nearest = s.projects[0];
  return `${s.projects.length} listed projects are within ${STATION_KM} km of ${s.name} station in a straight line${range && `, with flats priced from ${range}`}. The nearest is ${nearest.name}, ${distance(nearest.km)} away.`;
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const s = await stationPage((await params).station);
  if (!s) return {};
  return {
    title: `Flats near ${s.name} station: ${s.projects.length} projects`,
    description: answer(s),
    alternates: { canonical: `/navi-mumbai/near/${s.slug}` },
  };
}

export default async function NearStationPage({ params }: Params) {
  const s = await stationPage((await params).station);
  if (!s) notFound();
  const areas = [...new Map(s.projects.map((c) => [c.node, c.nodeName]))];
  return (
    <PageFrame trail={[...HUB, { name: `Near ${s.name} station`, path: `/navi-mumbai/near/${s.slug}` }]}>
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd(itemList(`Projects near ${s.name} station`, s.projects.map((c) => ({ name: c.name, path: `/projects/${c.slug}` }))))} />
      <h1>Flats near {s.name} station</h1>
      <p>{answer(s)}</p>
      <div className="table-scroll">
        <table>
          {s.modes.length > 0 && <caption>{s.name}: {s.modes.join(" and ")} station. Distances are straight lines, not walking routes.</caption>}
          <thead>
            <tr><th scope="col">Project</th><th scope="col">Distance</th><th scope="col">Developer</th><th scope="col">Status</th><th scope="col">Price range</th></tr>
          </thead>
          <tbody>
            {s.projects.map((c) => (
              <tr key={c.slug}>
                <th scope="row"><Link href={`/projects/${c.slug}`}>{c.name}</Link></th>
                <td>{distance(c.km)}</td>
                <td>{credit(c)}</td>
                <td>{possessionText(c.status, c.possession)}</td>
                <td>{cardPrice(c) ?? "Not listed"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="links">
        {areas.map(([slug, name]) => <li key={slug}><Link href={`/navi-mumbai/${slug}`}>All projects in {name}</Link></li>)}
      </ul>
    </PageFrame>
  );
}
