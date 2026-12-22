import { addChange, ALERT_FIELDS, describeChanges, type Changes } from "./alerts";
import { allProjects, getProject, projectName } from "./catalog";
import { q } from "./db";
import type { Project } from "./types";

/** The projects a signed-in buyer has saved. */

export async function savedSlugs(leadId: string): Promise<string[]> {
  const rows = await q<{ slug: string }>(
    "select p.slug from saved_projects s join projects p on p.id = s.project_id where s.lead_id = $1 order by s.saved_at desc, p.id",
    [leadId],
  );
  return rows.map((r) => r.slug);
}

/** "unknown" when there is no public project at that address; "had" when it was saved already. */
export async function saveProject(leadId: string, slug: string): Promise<"saved" | "had" | "unknown"> {
  const project = await getProject(slug);
  if (!project) return "unknown";
  const [row] = await q(
    "insert into saved_projects (lead_id, project_id) values ($1, $2) on conflict do nothing returning project_id",
    [leadId, project.id],
  );
  return row ? "saved" : "had";
}

/** Works for a project that has since been hidden, and by an old address. */
export async function removeProject(leadId: string, slug: string): Promise<void> {
  await q(
    `delete from saved_projects where lead_id = $1 and project_id in
       (select id from projects where slug = $2 union select project_id from slug_aliases where slug = $2)`,
    [leadId, slug],
  );
}

export interface Saved {
  slug: string;
  name: string;
  /** Missing when the project is not public at the moment. */
  project?: Project;
  /** Price, possession and status changes since the buyer saved it. */
  changes: string[];
}

export async function savedList(leadId: string): Promise<Saved[]> {
  const rows = await q<{ id: number; slug: string }>(
    `select p.id, p.slug from saved_projects s join projects p on p.id = s.project_id
     where s.lead_id = $1 order by s.saved_at desc, p.id`,
    [leadId],
  );
  if (!rows.length) return [];
  const changed = await q<{ project_id: number; field: string; old: string | null; new: string | null }>(
    `select c.project_id, c.field, c.old, c.new from catalogue_changes c
     join saved_projects s on s.project_id = c.project_id and s.saved_at <= c.at
     where s.lead_id = $1 and c.field = any($2::text[]) order by c.id`,
    [leadId, [...ALERT_FIELDS, "status"]],
  );
  const projects = new Map((await allProjects()).map((p) => [p.id, p]));
  return Promise.all(
    rows.map(async (r) => {
      const project = projects.get(r.id);
      return {
        slug: r.slug,
        name: project?.name ?? (await projectName(r.slug)) ?? r.slug,
        project,
        changes: project ? describeChanges(changed.filter((c) => c.project_id === r.id).reduce(addChange, {} as Changes), project.tier) : [],
      };
    }),
  );
}
