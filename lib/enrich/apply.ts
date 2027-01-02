import { readdir, readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { Refusal } from "@/lib/admin/http";
import { setFacts, type Facts } from "@/lib/admin/projects";
import { changeWithin, refresh, type Stored, type Touched } from "@/lib/admin/save";
import { q, tx } from "@/lib/db";
import { MAX_IMAGE_BYTES, putImage, readImage, removeImage, type ImageInfo } from "@/lib/storage";

/*
 * Adds developer-sourced details and pictures to projects already in the catalogue. A folder holds one
 * <REGISTRATION_NO>.json file per project, and the image files it names. Only blanks in project_staff are filled,
 * and a picture already added is not added again, so running a folder twice changes nothing.
 */

const https = z.url({ protocol: /^https$/, error: "must be an https:// address" }).max(1000);
const words = (max: number) => z.string().trim().min(1).max(max);

export const bundleSchema = z.strictObject({
  registration_no: z.string().trim().toUpperCase().regex(/^(P\d{11}|P[A-Z]\d{13})$/, "not a MahaRERA number"),
  batch: words(80).optional(),
  developer: words(120).optional(),
  website: https.optional(),
  description: words(600).optional(),
  amenities: z.array(words(60)).max(40).optional(),
  position: z.strictObject({ lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180), source: words(300) }).optional(),
  images: z.array(z.strictObject({
    file: words(300),
    kind: z.enum(["photo", "render", "plan"]),
    caption: words(200).optional(),
    credit: words(120),
    source_url: https,
  })).max(8).optional(),
  sources: z.array(https).min(1).max(40),
});
export type Bundle = z.output<typeof bundleSchema>;
type Picture = NonNullable<Bundle["images"]>[number];

export interface Applied {
  bundles: number;
  applied: number;
  unchanged: number;
  skipped: { file: string; why: string }[];
  images: number;
}

/** Where bundles are put on the server: `enrichment` inside DATA_DIR, or .data. */
export function enrichmentDir(): string {
  const data = process.env.DATA_DIR;
  return path.join(data && !data.startsWith("memory://") ? data : path.join(process.cwd(), ".data"), "enrichment");
}

/** What the bundle can add to staff's side: only what is blank there now. */
function blanks(staff: Stored["staff"], b: Bundle): { facts: Facts; website: string | null } {
  const facts: Facts = {};
  if (b.developer && !staff?.developer) facts.developer = b.developer;
  if (b.description && !staff?.description) facts.description = b.description;
  if (b.amenities?.length && !staff?.amenities.length) facts.amenities = [...new Set(b.amenities)];
  return { facts, website: b.website && !staff?.website ? b.website : null };
}

async function picturesOnFile(run: typeof q, projectId: number): Promise<Set<string>> {
  const rows = await run<{ url: string }>(
    `select source_url as url from media where project_id = $1 and source_url is not null
     union select v ->> 'image' from project_enrichment e, jsonb_array_elements(e.sources) v where e.project_id = $1 and v ? 'image'`,
    [projectId],
  );
  return new Set(rows.map((r) => r.url));
}

/** The pages read and the position offered, as kept in project_enrichment.sources. */
const record = (b: Bundle): unknown[] => [...new Set(b.sources), ...(b.position ? [{ position: b.position }] : [])];

/** Reads one picture from inside the folder. Anything that leads out of it is refused. */
async function readPicture(dir: string, file: string): Promise<{ bytes: Buffer; image: ImageInfo }> {
  if (path.isAbsolute(file) || file.split(/[/\\]/).includes("..")) throw new Refusal(`${file}: a picture must be inside the folder.`);
  let full: string;
  try {
    full = await realpath(path.join(dir, file));
  } catch {
    throw new Refusal(`${file} is not in the folder.`);
  }
  // A link inside the folder can still point outside it.
  if (!full.startsWith((await realpath(dir)) + path.sep)) throw new Refusal(`${file}: a picture must be inside the folder.`);
  const info = await stat(full);
  if (!info.isFile() || info.size > MAX_IMAGE_BYTES) throw new Refusal(`${file} is not a file of 8 MB or less.`);
  const bytes = await readFile(full);
  const image = readImage(bytes);
  if (!image) throw new Refusal(`${file} is not a JPEG, PNG or WebP picture.`);
  if (image.width * image.height > 60_000_000) throw new Refusal(`${file} has too many pixels.`);
  return { bytes, image };
}

async function readBundle(file: string): Promise<Bundle> {
  let json: unknown;
  try {
    json = JSON.parse(await readFile(file, "utf8"));
  } catch {
    throw new Refusal("It is not valid JSON.");
  }
  const parsed = bundleSchema.safeParse(json);
  if (parsed.success) return parsed.data;
  const [issue] = parsed.error.issues;
  throw new Refusal(`${issue.path.join(".") || "The file"}: ${issue.message}`);
}

interface One { changed: boolean; images: number; touched?: Touched }

async function applyOne(dir: string, file: string, by: string, dryRun: boolean): Promise<One> {
  const b = await readBundle(path.join(dir, file));
  const [project] = await q<{ id: number; slug: string; name: string | null; staff: Stored["staff"] }>(
    `select p.id, p.slug, coalesce(s.name, r.name) as name, to_jsonb(s) as staff from phases h join projects p on p.id = h.project_id
     left join project_staff s on s.project_id = p.id left join project_register r on r.project_id = p.id
     where h.rera_no = $1`,
    [b.registration_no],
  );
  if (!project) throw new Refusal(`No project has the registration ${b.registration_no}.`);

  const seen = await picturesOnFile(q, project.id);
  const fresh: (Picture & { bytes: Buffer; image: ImageInfo })[] = [];
  for (const picture of b.images ?? []) {
    if (seen.has(picture.source_url)) continue;
    seen.add(picture.source_url);
    fresh.push({ ...picture, ...(await readPicture(dir, picture.file)) });
  }

  const todo = blanks(project.staff, b);
  const [known] = await q<{ has: boolean }>("select sources @> $2::jsonb as has from project_enrichment where project_id = $1", [project.id, JSON.stringify(record(b))]);
  if (!fresh.length && !Object.keys(todo.facts).length && !todo.website && known?.has) return { changed: false, images: 0 };
  if (dryRun) return { changed: true, images: fresh.length };

  const stored: string[] = [];
  const kept = new Set<string>();
  try {
    for (const picture of fresh) stored.push(await putImage(picture.bytes, picture.image.type));
    const detail: Record<string, unknown> = { file, ...(b.batch && { batch: b.batch }) };
    const added: string[] = [];
    const { touched } = await tx((run) =>
      changeWithin(run, { email: by }, { slug: project.slug }, "project_enrich", async (run, p) => {
        // Worked out again now that the project is locked: someone may have saved since.
        const now = blanks(p.staff, b);
        if (Object.keys(now.facts).length || now.website) await setFacts(run, p.id, now.facts);
        if (now.website) await run("update project_staff set website = $2 where project_id = $1", [p.id, now.website]);
        const onFile = await picturesOnFile(run, p.id);
        for (const [i, picture] of fresh.entries()) {
          if (onFile.has(picture.source_url)) continue;
          await run(
            `insert into media (project_id, kind, url, alt, credit, source_url, width, height, sort)
             values ($1, $2, $3, $4, $5, $6, $7, $8, (select coalesce(max(sort) + 1, 0) from media where project_id = $1))`,
            [p.id, picture.kind, stored[i], picture.caption ?? project.name ?? "Project picture", picture.credit, picture.source_url, picture.image.width, picture.image.height],
          );
          added.push(stored[i]);
        }
        if (added.length) detail.pictures = added;
        const sources = [...record(b), ...fresh.map((x) => ({ image: x.source_url }))];
        await run(
          `insert into project_enrichment as e (project_id, batch, sources) values ($1, $2, $3::jsonb)
           on conflict (project_id) do update set batch = coalesce(excluded.batch, e.batch), enriched_at = now(),
             sources = e.sources || (select coalesce(jsonb_agg(v), '[]') from jsonb_array_elements(excluded.sources) v
                                     where not e.sources @> jsonb_build_array(v))`,
          [p.id, b.batch ?? null, JSON.stringify(sources)],
        );
      }, detail),
    );
    for (const url of added) kept.add(url);
    return { changed: true, images: added.length, touched };
  } finally {
    // A file no row points to is of no use to anyone.
    for (const url of stored) if (!kept.has(url)) await removeImage(url).catch(() => {});
  }
}

export async function applyEnrichment({ dir, by, dryRun }: { dir: string; by: string; dryRun: boolean }): Promise<Applied> {
  let files: string[];
  try {
    // worklist.json is the list of projects still to do (scripts/enrich-list.mjs), not a bundle.
    files = (await readdir(dir)).filter((f) => f.endsWith(".json") && f !== "worklist.json").sort();
  } catch {
    throw new Refusal("There is no enrichment folder on the server (enrichment, inside DATA_DIR). Copy the bundles there first.", 503);
  }
  const out: Applied = { bundles: files.length, applied: 0, unchanged: 0, skipped: [], images: 0 };
  const touched: Touched[] = [];
  try {
    for (const file of files) {
      try {
        const one = await applyOne(dir, file, by, dryRun);
        if (one.changed) out.applied++;
        else out.unchanged++;
        out.images += one.images;
        if (one.touched) touched.push(one.touched);
      } catch (e) {
        if (!(e instanceof Refusal)) throw e;
        out.skipped.push({ file, why: e.message });
      }
    }
  } finally {
    // Once for the whole folder: clearing the pages after every project would be slow. Also after a run that stopped part way.
    if (touched.length) await refresh(touched);
  }
  return out;
}
