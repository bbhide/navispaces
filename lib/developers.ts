import { allCards, allProjects } from "./catalog";
import { MIN_PROJECTS } from "./filters";
import type { Card, Status } from "./types";

/** "CBD Belapur" -> "cbd-belapur". For the addresses of developer and station pages. */
export const slugify = (text: string) =>
  text.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** When anything shown about these public projects last changed. */
export async function lastChange(slugs: string[]): Promise<Date> {
  const wanted = new Set(slugs);
  const times = (await allProjects()).filter((p) => wanted.has(p.slug)).map((p) => Date.parse(p.updatedAt));
  return new Date(times.length ? Math.max(...times) : 0);
}

export interface DeveloperPage {
  slug: string;
  name: string;
  /** Earliest possession first, unknown dates last. */
  projects: Card[];
  counts: Record<Status, number>;
}

/** Developers with enough public projects to have a page, by name. */
export async function developerPages(): Promise<DeveloperPage[]> {
  const bySlug = new Map<string, Card[]>();
  for (const c of await allCards()) {
    const slug = slugify(c.developer);
    if (slug) bySlug.set(slug, [...(bySlug.get(slug) ?? []), c]);
  }
  return [...bySlug]
    .filter(([, list]) => list.length >= MIN_PROJECTS)
    .map(([slug, list]) => {
      const counts: Record<Status, number> = { "new-launch": 0, "under-construction": 0, ready: 0 };
      for (const c of list) counts[c.status]++;
      const projects = [...list].sort((a, b) => (a.possession || "9999").localeCompare(b.possession || "9999") || a.name.localeCompare(b.name));
      return { slug, name: list[0].developer, projects, counts };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function developerPage(slug: string): Promise<DeveloperPage | undefined> {
  return (await developerPages()).find((d) => d.slug === slug);
}
