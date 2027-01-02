import { q } from "@/lib/db";
import type { Staff } from "@/lib/staff";
import { putImage, readImage, removeImage } from "@/lib/storage";
import { z } from "zod";
import { date, number, required, text, today } from "./fields";
import { Refusal } from "./http";
import { changeProject } from "./save";

type Who = Pick<Staff, "email">;

/** The pictures staff can upload. Brochures and videos are other kinds of file and are not taken here. */
export const KINDS = ["photo", "render", "plan"] as const;

const permission = {
  permission_who: text("Who gave permission", 120).optional(),
  permission_date: date("The date of the permission").optional(),
  permission_ref: text("The reference", 200).optional(),
};
export const mediaBody = z.object({
  kind: z.enum(KINDS, { error: "Choose what kind of picture it is." }),
  alt: required("A description of the picture", 200),
  ...permission,
});
export const mediaEditBody = z.object({
  alt: required("A description of the picture", 200),
  sort: number("The order", 0, 1000).optional(),
  ...permission,
  withdraw: z.boolean().optional(), // permission taken back
});

/** One line for the record, or null when nothing was filled in. Half a permission is refused, so it is not taken for one. */
function permissionText(b: { permission_who?: string | null; permission_date?: string | null; permission_ref?: string | null }): string | null {
  const parts = [b.permission_who, b.permission_date, b.permission_ref];
  if (parts.every((p) => !p)) return null;
  if (parts.some((p) => !p)) throw new Refusal("A permission needs all three: who gave it, the date, and a reference such as an email.");
  if (b.permission_date! > today()) throw new Refusal("The date of the permission cannot be in the future.");
  return `${b.permission_who}, ${b.permission_date}. Reference: ${b.permission_ref}`;
}

/** Keeps a picture. Without a permission on file it is stored, and only staff can see it. */
export async function addMedia(staff: Who, slug: string, bytes: Buffer, body: z.output<typeof mediaBody>) {
  const allowed = permissionText(body);
  const image = readImage(bytes);
  if (!image) throw new Refusal("That is not a picture we can use. Upload a JPEG, PNG or WebP file.", 415);
  if (image.width * image.height > 60_000_000) throw new Refusal("That picture has too many pixels. Make it smaller first.");
  const [project] = await q("select 1 from projects where slug = $1", [slug]);
  if (!project) throw new Refusal("That project is not in the catalogue.", 404);

  const url = await putImage(bytes, image.type);
  try {
    const { value } = await changeProject(staff, slug, "media_add", async (run, p) => {
      const [row] = await run<{ id: number }>(
        `insert into media (project_id, kind, url, alt, permission, width, height, sort)
         values ($1, $2, $3, $4, $5, $6, $7, (select coalesce(max(sort) + 1, 0) from media where project_id = $1)) returning id`,
        [p.id, body.kind, url, body.alt, allowed, image.width, image.height],
      );
      return row.id;
    }, { kind: body.kind, url, permission: allowed });
    return { id: value, public: allowed !== null };
  } catch (e) {
    // The row may have been saved and only the refresh after it have failed. Then the picture must stay.
    const [kept] = await q("select 1 from media where url = $1", [url]);
    if (!kept) await removeImage(url).catch(() => {});
    throw e;
  }
}

async function find(id: number) {
  const [row] = await q<{ slug: string; url: string }>("select p.slug, m.url from media m join projects p on p.id = m.project_id where m.id = $1", [id]);
  if (!row) throw new Refusal("That picture is no longer here.", 404);
  return row;
}

export async function editMedia(staff: Who, id: number, body: z.output<typeof mediaEditBody>) {
  const { slug } = await find(id);
  const allowed = permissionText(body);
  await changeProject(staff, slug, "media_edit", (run) =>
    run(
      `update media set alt = $2, sort = coalesce($3, sort), permission = case when $4 then null else coalesce($5, permission) end,
         withdrawn = $4 or (withdrawn and $5::text is null) where id = $1`,
      [id, body.alt, body.sort ?? null, body.withdraw ?? false, allowed],
    ), { id, alt: body.alt, ...(allowed && { permission: allowed }), ...(body.withdraw && { withdrawn: true }) });
}

export async function deleteMedia(staff: Who, id: number) {
  const { slug, url } = await find(id);
  await changeProject(staff, slug, "media_remove", (run) => run("delete from media where id = $1", [id]), { id, url });
  // The row is gone, so the site no longer shows it. A file left behind is worth a note, not a failed save.
  await removeImage(url).catch((e) => console.error("Could not delete a picture:", e instanceof Error ? e.message : e));
}

/** Whether the public may be sent this locally kept file: it may be shown (mayShow in lib/publish.ts) and its project is switched on. */
export async function mayServe(url: string): Promise<boolean> {
  const [row] = await q(
    `select 1 from media m join projects p on p.id = m.project_id
     where m.url = $1 and not m.withdrawn and p.published and p.tier <> 'held'
       and (btrim(coalesce(m.permission, '')) <> '' or (btrim(coalesce(m.credit, '')) <> '' and m.source_url is not null))`,
    [url],
  );
  return row !== undefined;
}
