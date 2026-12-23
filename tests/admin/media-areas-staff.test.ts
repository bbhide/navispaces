import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { PATCH as area } from "@/app/api/admin/areas/[slug]/route";
import { DELETE as removeMedia, PATCH as editMedia } from "@/app/api/admin/media/[id]/route";
import { GET as file } from "@/app/api/admin/media/[id]/file/route";
import { POST as addMedia } from "@/app/api/admin/projects/[slug]/media/route";
import { PATCH as editStaff } from "@/app/api/admin/staff/[id]/route";
import { POST as addStaff } from "@/app/api/admin/staff/route";
import { getProject } from "@/lib/catalog";
import { q } from "@/lib/db";
import { MOST, purgePaths } from "@/lib/purge";
import { mayServe } from "@/lib/admin/media";
import { MAX_IMAGE_BYTES, putImage, removeImage } from "@/lib/storage";
import { call, freshDb } from "../helpers";
import { png, sample, send, signIn, upload } from "./helpers";

let slug: string, dir: string;
beforeEach(async () => {
  await freshDb();
  dir = mkdtempSync(path.join(tmpdir(), "media-"));
  vi.stubEnv("MEDIA_DIR", dir);
  await signIn("data");
  slug = await sample();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  rmSync(dir, { recursive: true, force: true });
});

const FIELDS = { kind: "photo", alt: "The site" };
const PERMISSION = { permission_who: "A. Person", permission_date: "2026-01-02", permission_ref: "Email 12" };

test("an upload is judged by its bytes, not its name", async () => {
  for (const bad of ["<svg xmlns='http://www.w3.org/2000/svg'/>", "GIF89a......................................", "<html>"])
    expect((await send(addMedia, { params: { slug }, body: upload(bad, "photo.png", FIELDS) })).status).toBe(415);
  expect((await send(addMedia, { params: { slug }, body: upload(Buffer.concat([png(), Buffer.alloc(MAX_IMAGE_BYTES)]), "big.png", FIELDS) })).status).toBe(413);
  expect(await q("select 1 from media")).toEqual([]);
  expect(readdirSync(dir)).toEqual([]);
});

test("a picture without a permission is kept, seen by staff, and hidden from the public", async () => {
  const r = await send(addMedia, { params: { slug }, body: upload(png(), "whatever.txt", FIELDS) });
  expect(r.json).toMatchObject({ public: false });
  const params = { id: String(r.json.id) };
  const [{ url, width, height }] = await q<{ url: string; width: number; height: number }>("select url, width, height from media");
  expect([width, height]).toEqual([4, 3]);
  expect((await getProject(slug))!.media).toEqual([]);
  expect(await mayServe(url)).toBe(false);
  const seen = await call(file, { params });
  expect([seen.status, seen.headers.get("content-type")]).toEqual([200, "image/png"]);

  // Half a permission is not one.
  expect((await send(editMedia, { method: "PATCH", params, body: { alt: "The site", permission_who: "A. Person" } })).status).toBe(400);
  expect((await send(editMedia, { method: "PATCH", params, body: { alt: "The site", ...PERMISSION } })).status).toBe(200);
  expect((await getProject(slug))!.media).toHaveLength(1);
  expect(await mayServe(url)).toBe(true);
  await send(editMedia, { method: "PATCH", params, body: { alt: "The site", withdraw: true } });
  expect(await mayServe(url)).toBe(false);

  expect((await send(removeMedia, { method: "DELETE", params })).status).toBe(200);
  expect(readdirSync(dir)).toEqual([]);
});

test("with R2 set up, pictures go there under its public address", async () => {
  for (const [k, v] of Object.entries({ R2_ACCOUNT_ID: "acc", R2_ACCESS_KEY_ID: "id", R2_SECRET_ACCESS_KEY: "secret", R2_BUCKET: "pics", R2_PUBLIC_URL: "https://media.example/" })) vi.stubEnv(k, v);
  const sent: Request[] = [];
  vi.stubGlobal("fetch", async (r: Request) => { sent.push(r); return new Response(null, { status: r.method === "PUT" ? 200 : 204 }); });
  const url = await putImage(png(), "image/png");
  expect(url).toMatch(/^https:\/\/media\.example\/[a-f0-9]{32}\.png$/);
  await removeImage(url);
  expect(sent.map((r) => [r.method, r.url.replace(/[a-f0-9]{32}/, "KEY")])).toEqual(["PUT", "DELETE"].map((m) => [m, "https://acc.r2.cloudflarestorage.com/pics/KEY.png"]));
  expect(sent[0].headers.get("authorization")).toMatch(/^AWS4-HMAC-SHA256 .*\/auto\/s3\/aws4_request/);
});

test("in production, half of R2's settings is an error that names the rest", async () => {
  vi.stubEnv("R2_BUCKET", "pics");
  vi.stubEnv("R2_ACCOUNT_ID", "acc");
  expect(await putImage(png(), "image/png")).toMatch(/^\/media\//); // elsewhere, the folder is used
  vi.stubEnv("NODE_ENV", "production");
  await expect(putImage(png(), "image/png")).rejects.toThrow("Not set: R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_PUBLIC_URL.");
  expect(readdirSync(dir)).toHaveLength(1);
});

test("a picture in a store we cannot reach is not said to be deleted", async () => {
  await q("insert into media (project_id, kind, url, alt) select id, 'photo', $1, 'The site' from projects where slug = $2", [`https://media.example/${"a".repeat(32)}.png`, slug]);
  const [{ id }] = await q<{ id: number }>("select id from media");
  const r = await send(removeMedia, { method: "DELETE", params: { id: String(id) } });
  expect(r).toMatchObject({ status: 503, json: { error: expect.stringContaining("was not deleted") } });
  expect(await q("select 1 from media")).toHaveLength(1);
});

test("clearing Cloudflare's cache does nothing until set up, and never throws", async () => {
  const fetched = vi.fn(async (...args: unknown[]) => { void args; throw new Error("down"); });
  vi.stubGlobal("fetch", fetched);
  await purgePaths(["/"]);
  expect(fetched).not.toHaveBeenCalled();
  vi.stubEnv("CF_ZONE_ID", "zone");
  vi.stubEnv("CF_PURGE_TOKEN", "token");
  const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
  const paths = (n: number) => Array.from({ length: n }, (_, i) => `/p${i}`);
  await purgePaths(paths(30));
  const sent = () => fetched.mock.calls.splice(0).map((c) => JSON.parse((c[1] as { body: string }).body));
  expect(sent().map((b) => b.files.length)).toEqual([30]);
  // Out of reach: it stops at the first call.
  await purgePaths(paths(61));
  expect(sent()).toHaveLength(1);
  // A refusal does not stop it.
  fetched.mockImplementation(async () => new Response(null, { status: 429 }) as never);
  await purgePaths(paths(61));
  expect(sent().map((b) => b.files.length)).toEqual([30, 30, 1]);
  await purgePaths(paths(MOST + 1));
  expect(sent()).toEqual([{ purge_everything: true }]);
  quiet.mockRestore();
});

test("an area's boundary is checked, confirmed on saving, and the area can be unpublished", async () => {
  const square = { type: "Polygon", coordinates: [[[73.1, 18.95], [73.15, 18.95], [73.15, 19.02], [73.1, 19.02], [73.1, 18.95]]] };
  const save = (boundary: unknown) => send(area, { method: "PATCH", params: { slug: "panvel" }, body: { boundary: typeof boundary === "string" ? boundary : JSON.stringify(boundary) } });
  for (const bad of ["{", { type: "Point", coordinates: [73, 19] }, { ...square, coordinates: [square.coordinates[0].slice(0, 4)] }, { ...square, coordinates: [square.coordinates[0].map(([x, y]) => [y, x])] }])
    expect((await save(bad)).status).toBe(400);
  expect((await save({ type: "Feature", properties: {}, geometry: square })).status).toBe(200);
  expect(await q("select boundary, boundary_status, boundary_source from nodes where slug = 'panvel'"))
    .toEqual([{ boundary: square, boundary_status: "confirmed", boundary_source: "staff:data@example.com" }]);
  expect(await getProject(slug)).toBeDefined();
  await send(area, { method: "PATCH", params: { slug: "panvel" }, body: { published: false } });
  expect(await getProject(slug)).toBeUndefined();
  expect((await q("select 1 from audit where action = 'area_edit'")).length).toBe(2);
});

test("the last admin and your own account are safe", async () => {
  const me = await signIn("admin", "one@example.com");
  const edit = (id: number, body: object) => send(editStaff, { method: "PATCH", params: { id: String(id) }, body });
  expect((await edit(me, { active: false })).json.error).toMatch(/last admin/);
  expect((await edit(me, { role: "data" })).json.error).toMatch(/last admin/);

  expect((await send(addStaff, { body: { email: "Two@Example.com", name: "Two", role: "admin" } })).status).toBe(200);
  expect((await send(addStaff, { body: { email: "two@example.com", name: "Two", role: "data" } })).status).toBe(409);
  const [{ id: two }] = await q<{ id: number }>("select id from staff where email = 'two@example.com'");
  expect((await edit(me, { active: false })).json.error).toMatch(/yourself/);
  expect((await edit(two, { role: "data" })).status).toBe(200);
  expect((await edit(two, { active: false })).status).toBe(200);
  expect(await q("select action from audit where target = 'staff:two@example.com' order by id")).toEqual([{ action: "staff_add" }, { action: "staff_role" }, { action: "staff_off" }]);
  expect(await q("select id from staff where role = 'admin' and active")).toEqual([{ id: me }]);
});
