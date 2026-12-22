import { allCards, allProjects } from "./catalog";
import { MIN_PROJECTS } from "./filters";
import { once } from "./once";
import type { Card, Status } from "./types";

/** "CBD Belapur" -> "cbd-belapur". For the addresses of developer and station pages. */
export const slugify = (text: string) =>
  text.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** When anything shown about these public projects last changed. */
export async function lastChange(slugs: string[]): Promise<Date> {
  const projects = await allProjects();
  const times = once(projects, "changed", () => new Map(projects.map((p) => [p.slug, Date.parse(p.updatedAt)])));
  return new Date(slugs.reduce((newest, slug) => Math.max(newest, times.get(slug) ?? 0), 0));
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
  const cards = await allCards();
  return once(cards, "developers", () => build(cards));
}

function build(cards: Card[]): DeveloperPage[] {
  const bySlug = new Map<string, Card[]>();
  for (const c of cards) {
    const slug = slugify(c.developer);
    if (!slug) continue;
    const list = bySlug.get(slug);
    if (list) list.push(c);
    else bySlug.set(slug, [c]);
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
