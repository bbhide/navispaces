import { beforeEach, expect, test } from "vitest";
import { Pictures } from "@/app/projects/Pictures";
import { mayServe } from "@/lib/admin/media";
import { getProject, invalidateCatalogue } from "@/lib/catalog";
import { q } from "@/lib/db";
import type { Media } from "@/lib/types";
import { renderToStaticMarkup } from "react-dom/server";
import { freshDb } from "../helpers";
import { projectId, sample } from "../admin/helpers";

beforeEach(freshDb);

test("a picture is public with a permission, or a credit and its source, and never once withdrawn", async () => {
  const slug = await sample();
  const id = await projectId(slug);
  await q("delete from media where project_id = $1", [id]);
  const add = (url: string, permission: string | null, credit: string | null, source: string | null, withdrawn = false) =>
    q("insert into media (project_id, kind, url, alt, permission, credit, source_url, withdrawn) values ($1, 'photo', $2, 'A', $3, $4, $5, $6)",
      [id, url, permission, credit, source, withdrawn]);
  await add("/permission", "Email, 3 Jan", null, null);
  await add("/credit", null, "Sample Builders", "https://builder.example/a.png");
  await add("/neither", null, null, null);
  await add("/credit-only", null, "Sample Builders", null);
  await add("/source-only", null, null, "https://builder.example/b.png");
  await add("/withdrawn", "Email, 3 Jan", "Sample Builders", "https://builder.example/c.png", true);
  await expect(add("/http", null, "Sample Builders", "http://builder.example/d.png")).rejects.toThrow();

  invalidateCatalogue();
  const media = (await getProject(slug))!.media;
  expect(media.map((m) => m.url)).toEqual(["/permission", "/credit"]);
  for (const url of ["/permission", "/credit"]) expect(await mayServe(url)).toBe(true);
  for (const url of ["/neither", "/credit-only", "/source-only", "/withdrawn"]) expect([url, await mayServe(url)]).toEqual([url, false]);
  const html = renderToStaticMarkup(Pictures({ media: media as Media[] }));
  expect(html.match(/Image: /g)).toHaveLength(1);
  expect(html).toContain("Image: Sample Builders");
});
