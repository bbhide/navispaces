import { allProjects, localityTrend } from "./catalog";
import { MIN_PROJECTS } from "./filters";
import { allNodes } from "./nodes";
import { once } from "./once";
import type { NodeInfo, Project } from "./types";

/**
 * Rates per area, for the rate pages and the downloadable series. Three measures that are never mixed:
 * asking rates of current public projects, the locality series (node_rates), and registered sales.
 */

export interface RegisteredQuarter {
  quarter: string; // its first day
  rate: number;
  sales: number;
  projects: number;
}

export interface NodeRates {
  node: NodeInfo;
  projects: Project[];
  /** Null when no public project here has an asking rate. */
  asking: { low: number; high: number; middle: number; count: number; checked: string } | null;
  locality: { label: string; points: { year: number; rate: number }[] };
  registered: RegisteredQuarter[];
  /** The newest "last checked" date among the projects, YYYY-MM-DD. */
  checked: string;
  lastModified: Date;
}

/** The middle value, each counted `weight` times. With an even count, halfway between the two middle ones. */
export function middle(values: { value: number; weight: number }[]): number {
  const sorted = [...values].sort((a, b) => a.value - b.value);
  const total = sorted.reduce((s, v) => s + v.weight, 0);
  const at = (position: number) => {
    let seen = 0;
    return sorted.find((v) => (seen += v.weight) >= position)!.value;
  };
  return Math.round((at(Math.floor((total + 1) / 2)) + at(Math.ceil((total + 1) / 2))) / 2);
}

/**
 * The database holds each project's middle rate per quarter and how many sales it rests on, not the sales
 * themselves. The area figure is the middle of those, counting each project's rate once per sale.
 */
function registeredByQuarter(projects: Project[]): RegisteredQuarter[] {
  const quarters = new Map<string, { value: number; weight: number }[]>();
  for (const p of projects) {
    for (const r of p.registeredPrices) {
      if (r.sales <= 0) continue;
      const list = quarters.get(r.quarter) ?? [];
      list.push({ value: r.rate, weight: r.sales });
      quarters.set(r.quarter, list);
    }
  }
  return [...quarters]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([quarter, list]) => ({ quarter, rate: middle(list), sales: list.reduce((s, v) => s + v.weight, 0), projects: list.length }));
}

/** Every area that has a rate page: three or more public projects, and at least one kind of rate to show. */
export async function allNodeRates(): Promise<NodeRates[]> {
  const [nodes, all] = await Promise.all([allNodes(), allProjects()]);
  return once(all, "rates", () => build(nodes, all));
}

async function build(nodes: NodeInfo[], all: Project[]): Promise<NodeRates[]> {
  const out: NodeRates[] = [];
  for (const node of nodes) {
    const projects = all.filter((p) => p.node === node.slug);
    if (projects.length < MIN_PROJECTS) continue;
    const priced = projects.filter((p) => p.ratePerSqft !== null);
    const rates = priced.map((p) => p.ratePerSqft!);
    const locality = await localityTrend(node.slug);
    const registered = registeredByQuarter(projects);
    if (!rates.length && !locality.points.length && !registered.length) continue;
    out.push({
      node,
      projects,
      asking: rates.length
        ? {
            low: Math.min(...rates),
            high: Math.max(...rates),
            middle: middle(rates.map((value) => ({ value, weight: 1 }))),
            count: rates.length,
            checked: priced.map((p) => p.lastChecked).sort().at(-1)!,
          }
        : null,
      locality,
      registered,
      checked: projects.map((p) => p.lastChecked).sort().at(-1)!,
      lastModified: new Date(Math.max(...projects.map((p) => Date.parse(p.updatedAt)))),
    });
  }
  return out;
}

export async function nodeRates(slug: string): Promise<NodeRates | undefined> {
  return (await allNodeRates()).find((r) => r.node.slug === slug);
}

export interface RateRow {
  area_slug: string;
  area: string;
  measure: "asking_lowest" | "asking_middle" | "asking_highest" | "locality" | "registered_middle";
  /** A year, a quarter's first day, or for asking rates the date last checked. */
  period: string;
  rate_per_sqft_carpet: number;
  /** Projects behind an asking rate, sales behind a registered one. Null for the locality series. */
  count: number | null;
  count_of: "projects" | "sales" | null;
  source: string;
}

export const CSV_COLUMNS = ["area_slug", "area", "measure", "period", "rate_per_sqft_carpet", "count", "count_of", "source"] as const;

export async function rateRows(): Promise<RateRow[]> {
  return (await allNodeRates()).flatMap((r) => {
    const row = (measure: RateRow["measure"], period: string, rate: number, count: number | null, count_of: RateRow["count_of"], source: string): RateRow =>
      ({ area_slug: r.node.slug, area: r.node.name, measure, period, rate_per_sqft_carpet: rate, count, count_of, source });
    const a = r.asking;
    return [
      ...(a
        ? (["low", "middle", "high"] as const).map((k) =>
            row(k === "low" ? "asking_lowest" : k === "high" ? "asking_highest" : "asking_middle", a.checked, a[k], a.count, "projects", "Asking rates of listed projects"))
        : []),
      ...r.locality.points.map((p) => row("locality", String(p.year), p.rate, null, null, r.locality.label)),
      ...r.registered.map((q) => row("registered_middle", q.quarter, q.rate, q.sales, "sales", "Registered agreements")),
    ];
  });
}

export function toCsv(rows: RateRow[]): string {
  const cell = (v: string | number | null) => {
    let s = v === null ? "" : String(v);
    if (/^[=+\-@]/.test(s)) s = `'${s}`; // a spreadsheet would run it as a formula
    return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  return [CSV_COLUMNS.join(","), ...rows.map((r) => CSV_COLUMNS.map((c) => cell(r[c])).join(","))].join("\r\n") + "\r\n";
}
