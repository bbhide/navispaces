import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { GET as media } from "@/app/media/[key]/route";
import { q } from "@/lib/db";
import { putImage } from "@/lib/storage";
import { call, freshDb } from "../helpers";
import { png, projectId, sample } from "./helpers";

let dir: string, slug: string;
beforeEach(async () => {
  await freshDb();
  dir = mkdtempSync(path.join(tmpdir(), "media-"));
  vi.stubEnv("MEDIA_DIR", dir);
  slug = await sample();
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

async function picture(permission: string | null): Promise<string> {
  const url = await putImage(png(), "image/png");
  await q("insert into media (project_id, kind, url, alt, permission) values ($1, 'photo', $2, 'The site', $3)", [await projectId(slug), url, permission]);
  return url.slice("/media/".length);
}

test("a picture with permission is served", async () => {
  const r = await call(media, { params: { key: await picture("A. Person, 2026-01-02") } });
  expect(r.status).toBe(200);
  expect(r.headers.get("content-type")).toBe("image/png");
  expect(r.headers.get("x-content-type-options")).toBe("nosniff");
  expect(r.headers.get("cache-control")).toBe("public, max-age=300");
});

test("a picture without permission is not found", async () => {
  expect((await call(media, { params: { key: await picture(null) } })).status).toBe(404);
});

test("a key that climbs out of the folder is not found", async () => {
  const key = await picture("A. Person, 2026-01-02");
  for (const bad of [`../${key}`, `..\\${key}`, "../../etc/passwd"])
    expect((await call(media, { params: { key: bad } })).status).toBe(404);
});
