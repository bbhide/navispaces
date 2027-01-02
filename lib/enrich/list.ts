import type { PhaseFacts } from "../import/extract";
import { inScope } from "../import/rules";

/* The projects worth enriching: those the import would bring in today, biggest first, then newest registered. */

export interface WorkItem {
  registration_nos: string[];
  project_name: string;
  promoter_name: string | null;
  brand_name: string | null;
  locality: string | null;
  units: number;
  registration_date: string | null;
  maharera_url: string | null;
}

export function workList(rows: PhaseFacts[], today: string): WorkItem[] {
  const projects = new Map<string, PhaseFacts[]>();
  for (const r of rows) projects.set(r.project_key, [...(projects.get(r.project_key) ?? []), r]);
  return [...projects.values()]
    .filter((phases) => inScope(phases, today))
    .map((phases) => {
      // The newest registration speaks for the project.
      const newest = [...phases].sort((a, b) => (b.registration_date ?? "").localeCompare(a.registration_date ?? ""));
      const first = (f: (p: PhaseFacts) => string | null) => newest.map(f).find(Boolean) ?? null;
      return {
        registration_nos: phases.map((p) => p.registration_no).sort(),
        project_name: newest[0].project_name,
        promoter_name: first((p) => p.promoter_name),
        brand_name: first((p) => p.brand_name),
        locality: first((p) => p.locality),
        units: phases.reduce((n, p) => n + (p.total_units ?? 0), 0),
        registration_date: first((p) => p.registration_date),
        maharera_url: first((p) => p.maharera_url),
      };
    })
    .sort((a, b) => b.units - a.units || (b.registration_date ?? "").localeCompare(a.registration_date ?? ""));
}
