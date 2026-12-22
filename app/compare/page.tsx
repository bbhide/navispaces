import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ComparePicker } from "@/components/ComparePicker";
import { Elevation } from "@/components/Elevation";
import { Footer } from "@/components/Footer";
import { TrackOnce } from "@/components/Tracker";
import { allProjects, getProject, nearby, NODES } from "@/lib/catalog";
import { allInCost } from "@/lib/cost";
import { bhkList, distance, month, price, rupees, statusLabel } from "@/lib/format";
import type { Project } from "@/lib/types";

export const metadata: Metadata = {
  title: "Compare two projects side by side",
  description: "Put two Navi Mumbai projects next to each other: all-in cost, rate per sq ft, possession, station distance and amenities.",
};

type Search = Promise<{ a?: string; b?: string }>;

export default function ComparePage({ searchParams }: { searchParams: Search }) {
  return (
    <>
      <main className="page">
        <nav className="crumbs" aria-label="Breadcrumb"><Link href="/">Navi Mumbai</Link> / Compare</nav>
        <h1>Compare two projects</h1>
        <Suspense fallback={<p className="muted" style={{ marginTop: "1rem" }}>Loading the comparison.</p>}>
          <Comparison searchParams={searchParams} />
        </Suspense>
      </main>
      <Footer />
    </>
  );
}

/** The cheapest flat with the most common bedroom count the two share, so the cost rows compare like with like. */
function comparable(a: Project, b: Project) {
  const shared = [2, 3, 1].find((n) => a.configs.some((c) => c.bhk === n) && b.configs.some((c) => c.bhk === n));
  const pick = (p: Project) => (shared ? p.configs.filter((c) => c.bhk === shared) : p.configs).reduce((m, c) => (c.price < m.price ? c : m));
  return { bhk: shared, a: pick(a), b: pick(b) };
}

async function Comparison({ searchParams }: { searchParams: Search }) {
  const { a: sa, b: sb } = await searchParams;
  const a = sa ? getProject(sa) : undefined;
  const b = sb ? getProject(sb) : undefined;
  const options = allProjects().map((p) => ({ slug: p.slug, label: `${p.name}, ${NODES[p.node].name}` }));
  if (!a || !b || a.slug === b.slug) {
    return (
      <>
        <p className="muted" style={{ marginTop: "0.75rem" }}>Choose any two. You can also tick Compare on two projects in the list.</p>
        <ComparePicker options={options} a={a?.slug} b={b?.slug} />
      </>
    );
  }
  const flat = comparable(a, b);
  const opts = { floor: 8, parking: true, woman: false };
  const cost = { a: allInCost(a, flat.a, opts), b: allInCost(b, flat.b, opts) };
  const near = { a: nearby(a), b: nearby(b) };
  const schools = (n: typeof near.a) => n.schoolsWithin2km;
  const perSqft = { a: cost.a.total / flat.a.carpet, b: cost.b.total / flat.b.carpet };
  const possession = (p: Project) => (p.status === "ready" ? "0000-00" : p.possession);

  type Row = { label: string; a: React.ReactNode; b: React.ReactNode; an?: string; bn?: string; win?: "a" | "b" | null };
  const lower = (x: number, y: number): "a" | "b" | null => (x === y ? null : x < y ? "a" : "b");
  const rows: Row[] = [
    { label: "Area", a: NODES[a.node].name, b: NODES[b.node].name },
    { label: "Developer", a: a.developer, b: b.developer },
    { label: "Status", a: statusLabel(a.status), b: statusLabel(b.status) },
    { label: "Possession", a: a.status === "ready" ? "Now" : month(a.possession), b: b.status === "ready" ? "Now" : month(b.possession), win: possession(a) === possession(b) ? null : possession(a) < possession(b) ? "a" : "b" },
    { label: "Flats", a: bhkList([...new Set(a.configs.map((c) => c.bhk))]), b: bhkList([...new Set(b.configs.map((c) => c.bhk))]) },
    { label: flat.bhk ? `Cheapest ${flat.bhk} BHK` : "Cheapest flat", a: price(flat.a.price), an: `${flat.a.bhk} BHK, ${flat.a.carpet} sq ft carpet`, b: price(flat.b.price), bn: `${flat.b.bhk} BHK, ${flat.b.carpet} sq ft carpet`, win: lower(flat.a.price, flat.b.price) },
    { label: "All-in cost for that flat", a: rupees(cost.a.total), an: "floor 8, with parking, duty, GST", b: rupees(cost.b.total), bn: "floor 8, with parking, duty, GST", win: lower(cost.a.total, cost.b.total) },
    { label: "All-in cost per sq ft", a: rupees(perSqft.a), b: rupees(perSqft.b), win: lower(perSqft.a, perSqft.b) },
    { label: "Expected rent", a: `${rupees(flat.a.rent)} a month`, b: `${rupees(flat.b.rent)} a month` },
    { label: "Towers", a: `${a.towers} of ${a.floors} floors`, an: `${a.units} homes`, b: `${b.towers} of ${b.floors} floors`, bn: `${b.units} homes` },
    { label: "Nearest station", a: distance(near.a.stations[0].km), an: near.a.stations[0].name, b: distance(near.b.stations[0].km), bn: near.b.stations[0].name, win: lower(near.a.stations[0].km, near.b.stations[0].km) },
    { label: "Airport", a: distance(near.a.airportKm), b: distance(near.b.airportKm), win: lower(near.a.airportKm, near.b.airportKm) },
    { label: "Atal Setu", a: distance(near.a.setuKm), b: distance(near.b.setuKm), win: lower(near.a.setuKm, near.b.setuKm) },
    { label: "Schools within 2 km", a: schools(near.a), b: schools(near.b), win: schools(near.a) === schools(near.b) ? null : schools(near.a) > schools(near.b) ? "a" : "b" },
    { label: "Maintenance", a: `₹${a.maintenancePerSqft} per sq ft a month`, b: `₹${b.maintenancePerSqft} per sq ft a month`, win: lower(a.maintenancePerSqft, b.maintenancePerSqft) },
    { label: "Amenities", a: a.amenities.join(", "), b: b.amenities.join(", ") },
    { label: "MahaRERA number", a: a.reraNo, b: b.reraNo },
  ];
  const tag = (win: Row["win"], side: "a" | "b", label: string) =>
    win === side ? <span className="better">{/cost|cheapest/i.test(label) ? "Lower" : /school/i.test(label) ? "More" : /possession/i.test(label) ? "Sooner" : /maintenance/i.test(label) ? "Lower" : "Nearer"}</span> : null;

  return (
    <>
      <TrackOnce type="compare" meta={{ slugs: [a.slug, b.slug] }} />
      <ComparePicker key={`${a.slug}-${b.slug}`} options={options} a={a.slug} b={b.slug} />
      <div className="cmp-wrap">
        <table className="cmp">
          <thead>
            <tr>
              <td style={{ background: "var(--wash)", borderBottom: "2px solid var(--ink)" }} />
              {[a, b].map((p) => (
                <th key={p.slug} scope="col">
                  <Elevation towers={p.towers} floors={p.floors} />
                  <h2><Link href={`/projects/${p.slug}`}>{p.name}</Link></h2>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label}>
                <th scope="row">{r.label}</th>
                <td>{r.a}{tag(r.win, "a", r.label)}{r.an && <small>{r.an}</small>}</td>
                <td>{r.b}{tag(r.win, "b", r.label)}{r.bn && <small>{r.bn}</small>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="small muted" style={{ marginTop: "0.75rem" }}>Sample data. Distances are straight-line. The marks show which side is lower, nearer or sooner on that row, not which project is better overall.</p>
    </>
  );
}
