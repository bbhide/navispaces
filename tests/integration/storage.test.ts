import { randomBytes, randomUUID } from "node:crypto";
import path from "node:path";
import { AwsClient } from "aws4fetch";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { DELETE as removeMedia } from "@/app/api/admin/media/[id]/route";
import { POST as addMedia } from "@/app/api/admin/projects/[slug]/media/route";
import { GET as local } from "@/app/media/[key]/route";
import { q } from "@/lib/db";
import { MAX_IMAGE_BYTES } from "@/lib/storage";
import { png, sample, send, signIn, upload } from "../admin/helpers";
import { call, freshDb } from "../helpers";
import { shortTimeouts, standIn, watchLog } from "./stand-in";

/*
 * Pictures against a real S3 store. Skipped unless S3_TEST_ENDPOINT is set:
 *
 *   docker run -d --name s3-test -p 127.0.0.1:9010:9000 -e MINIO_ROOT_USER=localtest -e MINIO_ROOT_PASSWORD=localtestsecret minio/minio server /data
 *   S3_TEST_ENDPOINT=http://127.0.0.1:9010 S3_TEST_KEY=localtest S3_TEST_SECRET=localtestsecret npx vitest run tests/integration/storage.test.ts
 *
 * It makes a bucket of its own and removes it.
 */
const { S3_TEST_ENDPOINT: endpoint, S3_TEST_KEY: key = "", S3_TEST_SECRET: secret = "" } = process.env;
const bucket = `test-${randomUUID()}`;
const site = `${endpoint}/${bucket}`;
const PERMISSION = { permission_who: "A. Person", permission_date: "2026-01-02", permission_ref: "Email" };
const CLEAR = "The picture could not be stored, so nothing was saved. Try again in a few minutes. If it keeps happening, tell the person who runs the site.";

let slug: string;
let log: () => string;
const add = (bytes: Buffer, name = "site.png") =>
  send(addMedia, { params: { slug }, body: upload(bytes, name, { kind: "photo", alt: "The site", ...PERMISSION }) });
const rows = () => q<{ id: number; url: string }>("select id, url from media");
/** A picture of this many bytes, with a true header. */
const picture = (size: number) => Buffer.concat([png(), randomBytes(size - png().length)]);

beforeEach(async () => {
  await freshDb();
  slug = await sample();
  // MEDIA_DIR cannot be written, so a picture that took the wrong way fails here instead of landing on this machine.
  await signIn("data");
  for (const [k, v] of Object.entries({ MEDIA_DIR: path.join("/dev/null", "never"), R2_ENDPOINT: endpoint ?? "http://127.0.0.1:9", R2_ACCOUNT_ID: "", R2_ACCESS_KEY_ID: key || "test-key-id", R2_SECRET_ACCESS_KEY: secret || "test-secret", R2_BUCKET: bucket, R2_PUBLIC_URL: `${site}/` })) vi.stubEnv(k, v);
  log = watchLog();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe.skipIf(!endpoint)("against a real store", () => {
  const admin = new AwsClient({ accessKeyId: key || "x", secretAccessKey: secret || "x", service: "s3", region: "auto" });
  beforeAll(async () => {
    expect((await admin.fetch(site, { method: "PUT" })).status).toBe(200);
    // Anyone may read a picture whose address they know, as with an R2 bucket behind its public address.
    const policy = { Version: "2012-10-17", Statement: [{ Effect: "Allow", Principal: { AWS: ["*"] }, Action: ["s3:GetObject"], Resource: [`arn:aws:s3:::${bucket}/*`] }] };
    expect((await admin.fetch(`${site}?policy`, { method: "PUT", body: JSON.stringify(policy) })).status).toBe(204);
  });
  afterAll(async () => {
    // Refused while anything is left in it, so this also proves that every test cleaned up through the app.
    expect((await admin.fetch(site, { method: "DELETE" })).status).toBe(204);
  });

  test.each([["small", 40], ["6 MB", 6 * 1024 * 1024]])("a %s picture: stored, read at its public address, deleted", async (_name, size) => {
    const bytes = picture(size);
    expect((await add(bytes)).status).toBe(200);
    const [{ id, url }] = await rows();
    expect(url).toMatch(new RegExp(`^${site}/[a-f0-9]{32}\\.png$`));

    const res = await fetch(url);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(Buffer.from(await res.arrayBuffer()).equals(bytes)).toBe(true);
    // The app's own address is for pictures on this machine only.
    expect((await call(local, { params: { key: url.slice(url.lastIndexOf("/") + 1) } })).status).toBe(404);

    expect((await send(removeMedia, { method: "DELETE", params: { id: String(id) } })).status).toBe(200);
    expect(await rows()).toEqual([]);
    expect((await fetch(url)).status).toBe(404);
    expect(log()).toBe("");
  });

  test("a file that is not a picture, or is too large, never reaches the store", async () => {
    const fetched = vi.spyOn(globalThis, "fetch");
    expect((await add(Buffer.from("<svg onload=alert(1)>"), "site.png")).status).toBe(415);
    expect((await add(picture(MAX_IMAGE_BYTES + 1))).status).toBe(413);
    expect(fetched).not.toHaveBeenCalled();
    expect(await rows()).toEqual([]);
  });

  test.each([
    ["R2_SECRET_ACCESS_KEY", "not-the-secret", "HTTP 403 SignatureDoesNotMatch"],
    ["R2_ACCESS_KEY_ID", "not-the-key", "HTTP 403 InvalidAccessKeyId"],
    ["R2_BUCKET", "not-the-bucket", "HTTP 404 NoSuchBucket"],
  ])("a wrong %s: a clear message, the reason in the log, no row", async (name, value, reason) => {
    vi.stubEnv(name, value);
    expect(await add(png())).toMatchObject({ status: 503, json: { error: CLEAR } });
    expect(await rows()).toEqual([]);
    expect(log()).toContain(reason);
    for (const s of [secret, value]) expect(log()).not.toContain(s);
  });
});

describe("when the store is down", () => {
  test("nothing is listening", async () => {
    vi.stubEnv("R2_ENDPOINT", "http://127.0.0.1:9");
    expect(await add(png())).toMatchObject({ status: 503, json: { error: CLEAR } });
    expect(await rows()).toEqual([]);
  });

  test("it answers 503 or not at all: three tries at most, one time limit, no row", async () => {
    vi.stubEnv("R2_ENDPOINT", "");
    vi.stubEnv("R2_ACCOUNT_ID", "acc");
    const store = await standIn("https://acc.r2.cloudflarestorage.com", () => ({ status: 503, text: "<Error><Code>SlowDown</Code></Error>" }));
    try {
      expect(await add(png())).toMatchObject({ status: 503, json: { error: CLEAR } });
      expect(store.seen).toHaveLength(3);
      expect(new Set(store.seen.map((r) => r.path)).size).toBe(1);
      expect(store.seen[0]).toMatchObject({ method: "PUT", headers: { "content-type": "image/png", authorization: expect.stringMatching(/\/auto\/s3\/aws4_request/) } });
      expect(store.seen[0].path).toMatch(new RegExp(`^/${bucket}/[a-f0-9]{32}\\.png$`));
      expect(log()).toContain("HTTP 503 SlowDown");
      const limits = shortTimeouts();
      store.reply = () => "hang";
      expect(await add(png())).toMatchObject({ status: 503, json: { error: CLEAR } });
      expect(limits).toEqual([30_000]);
      expect(await rows()).toEqual([]);
    } finally {
      await store.close();
    }
  });

  test("a delete that fails says so and keeps the picture listed", async () => {
    vi.stubEnv("R2_ENDPOINT", "http://127.0.0.1:9");
    await q("insert into media (project_id, kind, url, alt) select id, 'photo', $1, 'The site' from projects where slug = $2", [`${site}/${"a".repeat(32)}.png`, slug]);
    const [{ id }] = await rows();
    expect((await send(removeMedia, { method: "DELETE", params: { id: String(id) } }))).toMatchObject({ status: 503, json: { error: expect.stringContaining("was not deleted") } });
    expect(await rows()).toHaveLength(1);
    expect(log()).toContain("did not delete a picture");
  });
});
