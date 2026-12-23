import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ComparePicker } from "@/components/ComparePicker";
import { Elevation } from "@/components/Elevation";
import { Footer } from "@/components/Footer";
import { TrackOnce } from "@/components/Tracker";
import { getProject, movedTo, nearby } from "@/lib/catalog";
import { listNames, MAX_COMPARE } from "@/lib/compare";
import { allInCost, hasCosts } from "@/lib/cost";
import { bhkList, distance, month, price, rupees, statusLabel } from "@/lib/format";
import { credit, promotersOf } from "@/lib/publish";
import { noindex } from "@/lib/seo";
import type { Project } from "@/lib/types";

type Search = Promise<{ p?: string | string[]; a?: string | string[]; b?: string | string[] }>;

export async function generateMetadata({ searchParams }: { searchParams: Search }): Promise<Metadata> {
  const { p, a, b } = await searchParams;
  return {
    title: p || a || b ? "Your comparison" : "Compare projects side by side",
    description: "Put up to four Navi Mumbai projects next to each other: all-in cost, rate per sq ft, possession, station distance and amenities.",
    // A chosen set is worth reading but not worth finding.
    ...((p || a || b) && noindex()),
  };
}

export default function ComparePage({ searchParams }: { searchParams: Search }) {
  return (
    <>
      <main className="page">
        <nav className="crumbs" aria-label="Breadcrumb"><Link href="/">Navi Mumbai</Link> / Compare</nav>
        <h1>Compare projects</h1>
        <Suspense fallback={<p className="muted" style={{ marginTop: "1rem" }}>Loading the comparison.</p>}>
          <Comparison searchParams={searchParams} />
        </Suspense>
      </main>
      <Footer />
    </>
  );
}

/** The cheapest flat of each project with a bedroom count they all share, so the cost rows compare like with like. */
function comparable(list: Project[]) {
  const bhk = [2, 3, 1].find((n) => list.every((p) => p.configs.some((c) => c.bhk === n)));
  const flats = list.map((p) => (bhk ? p.configs.filter((c) => c.bhk === bhk) : p.configs).reduce((m, c) => (c.price < m.price ? c : m)));
  return { bhk, flats };
}

/** What makes a value the best on its row, and the word for it when two or when more are compared. */
const BEST = {
  lowest: { pick: Math.min, words: ["Lower", "Lowest"] },
  nearest: { pick: Math.min, words: ["Nearer", "Nearest"] },
  soonest: { pick: Math.min, words: ["Sooner", "Soonest"] },
  most: { pick: Math.max, words: ["More", "Most"] },
} as const;

async function Comparison({ searchParams }: { searchParams: Search }) {
  const { p: sp, a: sa, b: sb } = await searchParams;
  // An address that gives the same name twice arrives as a list.
  const asked = [...new Set((sp ? [sp].flat().join().split(",") : [sa, sb].flat()).filter((x): x is string => Boolean(x)))];
  // Every row rests on an all-in cost, so only projects that have one can be compared. An old address still finds its project.
  const found = await Promise.all(asked.slice(0, 20).map(async (slug) => (await getProject(slug)) ?? getProject((await movedTo(slug)) ?? "")));
  const list = [...new Set(found)].filter((p) => p !== undefined).filter((p) => hasCosts(p)).slice(0, MAX_COMPARE);
  const picked = list.map((p) => ({ slug: p.slug, label: `${p.name}, ${p.nodeName}` }));
  if (list.length < 2) {
    return (
      <>
        <p className="muted" style={{ marginTop: "0.75rem" }}>Choose two to four. You can also tick Compare on projects in the list.</p>
        <ComparePicker picked={picked} />
      </>
    );
  }
  const { bhk, flats } = comparable(list);
  const costs = list.map((p, i) => allInCost(p, flats[i], { floor: 8, parking: true, woman: false }));
  const near = await Promise.all(list.map((p) => nearby(p)));
  const station = near.map((n) => n.stations.at(0));
  // Months since year 0, so possession dates can be ranked. A ready project counts as now.
  const months = (p: Project) => (p.status === "ready" ? 0 : !p.possession ? Infinity : Number(p.possession.slice(0, 4)) * 12 + Number(p.possession.slice(5, 7)));

  type Costed = (typeof list)[number];
  type Row = { label: string; cell: (p: Costed, i: number) => React.ReactNode; note?: (p: Costed, i: number) => string; best?: [keyof typeof BEST, (p: Costed, i: number) => number] };
  const rows: Row[] = [
    { label: "Area", cell: (p) => p.nodeName },
    { label: "Developer", cell: (p) => credit({ developer: p.developer, promoter: listNames(promotersOf(p.phases)) }) },
    { label: "Status", cell: (p) => statusLabel(p.status) },
    { label: "Possession", cell: (p) => (p.status === "ready" ? "Now" : p.possession ? month(p.possession) : "Not known"), best: ["soonest", months] },
    { label: "Flats", cell: (p) => bhkList([...new Set(p.configs.map((c) => c.bhk))]) },
    { label: bhk ? `Cheapest ${bhk} BHK` : "Cheapest flat", cell: (_, i) => price(flats[i].price), note: (_, i) => `${bhkList([flats[i].bhk])}, ${flats[i].carpet} sq ft carpet`, best: ["lowest", (_, i) => flats[i].price] },
    { label: "All-in cost for that flat", cell: (_, i) => rupees(costs[i].total), note: () => "floor 8, with parking, duty, GST", best: ["lowest", (_, i) => costs[i].total] },
    { label: "All-in cost per sq ft", cell: (_, i) => rupees(costs[i].total / flats[i].carpet), best: ["lowest", (_, i) => costs[i].total / flats[i].carpet] },
    { label: "Expected rent", cell: (_, i) => (flats[i].rent ? `${rupees(flats[i].rent)} a month` : "Not known") },
    { label: "Towers", cell: (p) => `${p.towers} of ${p.floors} floors`, note: (p) => `${p.units} homes` },
    { label: "Nearest station", cell: (_, i) => (station[i] ? distance(station[i].km) : "No station within range"), note: (_, i) => station[i]?.name ?? "", best: ["nearest", (_, i) => station[i]?.km ?? Infinity] },
    { label: "Airport", cell: (_, i) => distance(near[i].airportKm), best: ["nearest", (_, i) => near[i].airportKm] },
    { label: "Atal Setu", cell: (_, i) => distance(near[i].setuKm), best: ["nearest", (_, i) => near[i].setuKm] },
    { label: "Schools within 2 km", cell: (_, i) => near[i].schoolsWithin2km, best: ["most", (_, i) => near[i].schoolsWithin2km] },
    { label: "Maintenance", cell: (p) => `₹${p.maintenancePerSqft} per sq ft a month`, best: ["lowest", (p) => p.maintenancePerSqft] },
    { label: "Amenities", cell: (p) => p.amenities.join(", ") },
    { label: "MahaRERA number", cell: (p) => p.reraNo },
  ];
  /** The mark for the best value on a row. Projects that tie for best all get it; if every project ties, none does. */
  const marks = (row: Row): (string | null)[] => {
    if (!row.best) return list.map(() => null);
    const [kind, value] = row.best;
    const values = list.map(value), top = BEST[kind].pick(...values);
    if (values.every((v) => v === top)) return list.map(() => null);
    return values.map((v) => (v === top ? BEST[kind].words[list.length > 2 ? 1 : 0] : null));
  };

  return (
    <>
      <TrackOnce type="compare" meta={{ slugs: list.map((p) => p.slug) }} />
      <ComparePicker key={list.map((p) => p.slug).join()} picked={picked} />
      <div className="cmp-wrap" role="region" aria-label="Comparison table" tabIndex={0}>
        <table className="cmp" data-count={list.length} style={{ "--count": list.length } as React.CSSProperties}>
          <thead>
            <tr>
              <td className="cmp-corner" />
              {list.map((p) => (
                <th key={p.slug} scope="col">
                  <Elevation towers={p.towers} floors={p.floors} />
                  <h2><Link href={`/projects/${p.slug}`}>{p.name}</Link></h2>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const mark = marks(r);
              return (
                <tr key={r.label}>
                  <th scope="row">{r.label}</th>
                  {list.map((p, i) => (
                    <td key={p.slug}>{r.cell(p, i)}{mark[i] && <span className="better">{mark[i]}</span>}{r.note && <small>{r.note(p, i)}</small>}</td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="small muted" style={{ marginTop: "0.75rem" }}>
        {list.some((p) => p.sample) && "Sample data. "}Distances are straight-line. The marks show which project is {list.length > 2 ? "lowest, nearest or soonest" : "lower, nearer or sooner"} on that row, not which is better overall.
      </p>
    </>
  );
}
