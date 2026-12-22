import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { HUB, itemList, PageFrame } from "@/app/navi-mumbai/PageFrame";
import { listNames } from "@/lib/compare";
import { developerPage, type DeveloperPage } from "@/lib/developers";
import { cardPrice } from "@/lib/filters";
import { month, statusLabel } from "@/lib/format";
import { jsonLd } from "@/lib/seo";
import type { Status } from "@/lib/types";

type Params = { params: Promise<{ name: string }> };

export const revalidate = 60;
export function generateStaticParams() {
  return [];
}

const STATUSES: Status[] = ["new-launch", "under-construction", "ready"];

function answer(d: DeveloperPage): string {
  const areas = listNames([...new Set(d.projects.map((c) => c.nodeName))].sort());
  const counts = STATUSES.filter((s) => d.counts[s]).map((s) => `${d.counts[s]} ${statusLabel(s).toLowerCase()}`);
  return `${d.name} has ${d.projects.length} listed projects in Navi Mumbai, in ${areas}: ${listNames(counts)}.`;
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const d = await developerPage((await params).name);
  if (!d) return {};
  return {
    title: `${d.name} projects in Navi Mumbai: status and possession dates`,
    description: answer(d),
    alternates: { canonical: `/developers/${d.slug}` },
  };
}

export default async function DeveloperRoute({ params }: Params) {
  const d = await developerPage((await params).name);
  if (!d) notFound();
  return (
    <PageFrame trail={[...HUB, { name: d.name, path: `/developers/${d.slug}` }]}>
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd(itemList(`${d.name} projects in Navi Mumbai`, d.projects.map((c) => ({ name: c.name, path: `/projects/${c.slug}` }))))} />
      <h1>{d.name} projects in Navi Mumbai</h1>
      <p>{answer(d)}</p>
      <div className="table-scroll">
        <table>
          <thead>
            <tr><th scope="col">Project</th><th scope="col">Area</th><th scope="col">Status</th><th scope="col">Possession date</th><th scope="col">Price range</th></tr>
          </thead>
          <tbody>
            {d.projects.map((c) => (
              <tr key={c.slug}>
                <th scope="row"><Link href={`/projects/${c.slug}`}>{c.name}</Link></th>
                <td><Link href={`/navi-mumbai/${c.node}`}>{c.nodeName}</Link></td>
                <td>{statusLabel(c.status)}</td>
                <td>{c.possession ? month(c.possession) : "Not known"}</td>
                <td>{cardPrice(c) ?? "Not listed"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h2>By status</h2>
      <table>
        <thead><tr><th scope="col">Status</th><th scope="col">Projects</th></tr></thead>
        <tbody>
          {STATUSES.map((s) => <tr key={s}><th scope="row">{statusLabel(s)}</th><td>{d.counts[s]}</td></tr>)}
        </tbody>
      </table>
    </PageFrame>
  );
}
