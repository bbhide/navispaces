import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { AwsClient } from "aws4fetch";
import { Refusal } from "./admin/http";
import { purgePaths } from "./purge";

/**
 * Where uploaded pictures are kept: Cloudflare R2 when its settings are present, else a folder on this machine.
 *
 * R2 needs R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET and R2_PUBLIC_URL (the address the
 * bucket is served from). R2_ENDPOINT replaces the usual address, for a bucket kept in one jurisdiction
 * (https://<account>.eu.r2.cloudflarestorage.com) or another S3 store. Tested against MinIO, which checks the same
 * signatures (tests/integration/storage.test.ts), not yet against R2.
 *
 * With only some of them, production refuses pictures.
 *
 * On disk, files are in .data/media, or `media` inside DATA_DIR, or MEDIA_DIR. Their public address is /media/<key>.
 */
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

export type ImageType = "image/jpeg" | "image/png" | "image/webp";
const EXTENSION: Record<ImageType, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
/** Random, so the address of a picture that is not public yet cannot be guessed. */
const KEY = /^[a-f0-9]{32}\.(jpg|png|webp)$/;

export interface ImageInfo { type: ImageType; width: number; height: number }

/** What the bytes really are, whatever the file is called. Null for anything but a JPEG, PNG or WebP picture. */
export function readImage(b: Buffer): ImageInfo | null {
  const info = png(b) ?? jpeg(b) ?? webp(b);
  return info && info.width > 0 && info.height > 0 ? info : null;
}

function png(b: Buffer): ImageInfo | null {
  if (b.length < 33 || b.toString("latin1", 0, 8) !== "\x89PNG\r\n\x1a\n" || b.toString("latin1", 12, 16) !== "IHDR") return null;
  return { type: "image/png", width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
}

function jpeg(b: Buffer): ImageInfo | null {
  if (b.length < 4 || b.readUInt16BE(0) !== 0xffd8) return null;
  // Walk the segments to the frame header, which holds the size.
  for (let at = 2; at + 9 <= b.length; ) {
    if (b[at] !== 0xff) return null;
    const marker = b[at + 1];
    if (marker === 0xff) { at++; continue; }
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc)
      return { type: "image/jpeg", height: b.readUInt16BE(at + 5), width: b.readUInt16BE(at + 7) };
    const length = b.readUInt16BE(at + 2);
    if (length < 2) return null;
    at += 2 + length;
  }
  return null;
}

function webp(b: Buffer): ImageInfo | null {
  if (b.length < 30 || b.toString("latin1", 0, 4) !== "RIFF" || b.toString("latin1", 8, 12) !== "WEBP") return null;
  const type = "image/webp";
  const form = b.toString("latin1", 12, 16);
  if (form === "VP8 ") return { type, width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
  if (form === "VP8L") {
    const bits = b.readUInt32LE(21);
    return { type, width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (form === "VP8X") return { type, width: b.readUIntLE(24, 3) + 1, height: b.readUIntLE(27, 3) + 1 };
  return null;
}

function r2() {
  const { R2_ACCOUNT_ID: account, R2_ACCESS_KEY_ID: accessKeyId, R2_SECRET_ACCESS_KEY: secretAccessKey, R2_BUCKET: bucket, R2_PUBLIC_URL: site, R2_ENDPOINT } =
    process.env;
  if (!(account || R2_ENDPOINT) || !accessKeyId || !secretAccessKey || !bucket || !site) {
    const needed = { R2_ACCOUNT_ID: account || R2_ENDPOINT, R2_ACCESS_KEY_ID: accessKeyId, R2_SECRET_ACCESS_KEY: secretAccessKey, R2_BUCKET: bucket, R2_PUBLIC_URL: site };
    const missing = Object.entries(needed).filter(([, v]) => !v).map(([k]) => k);
    // Half set up, the server's own folder would quietly take the pictures and nobody would notice.
    if (process.env.NODE_ENV === "production" && missing.length < Object.keys(needed).length)
      throw new Refusal(`Picture storage is only partly set up, so nothing was changed. Tell the person who runs the site. Not set: ${missing.join(", ")}.`, 503);
    return null;
  }
  // Safe to repeat, because a picture's key is its own. The library's usual ten tries would outlast the time limit.
  const client = new AwsClient({ accessKeyId, secretAccessKey, service: "s3", region: "auto", retries: 2 });
  const endpoint = (R2_ENDPOINT || `https://${account}.r2.cloudflarestorage.com`).replace(/\/$/, "");
  return {
    site: site.replace(/\/$/, ""),
    send: (key: string, init: RequestInit) =>
      client.fetch(`${endpoint}/${bucket}/${key}`, { ...init, signal: AbortSignal.timeout(30_000) }),
  };
}

/** The store's own word for what is wrong, such as NoSuchBucket or SignatureDoesNotMatch. The rest of its answer can name keys. */
async function fault(res: Response): Promise<string> {
  const code = /<Code>(\w{1,60})<\/Code>/.exec(await res.text().catch(() => ""))?.[1];
  return `HTTP ${res.status}${code ? ` ${code}` : ""}`;
}

function mediaDir(): string {
  if (process.env.MEDIA_DIR) return process.env.MEDIA_DIR;
  const data = process.env.DATA_DIR;
  return path.join(data && !data.startsWith("memory://") ? data : path.join(process.cwd(), ".data"), "media");
}

/** Keeps a picture and returns its public address. */
export async function putImage(bytes: Buffer, type: ImageType): Promise<string> {
  const key = `${crypto.randomUUID().replaceAll("-", "")}.${EXTENSION[type]}`;
  const remote = r2();
  if (remote) {
    let problem: string | null;
    try {
      const res = await remote.send(key, {
        method: "PUT",
        body: new Uint8Array(bytes),
        headers: { "content-type": type, "cache-control": "public, max-age=31536000, immutable" },
      });
      problem = res.ok ? null : await fault(res);
    } catch (e) {
      problem = e instanceof Error ? e.message : "no answer";
    }
    if (problem) {
      console.error(`Picture storage did not take an upload: ${problem}`);
      throw new Refusal("The picture could not be stored, so nothing was saved. Try again in a few minutes. If it keeps happening, tell the person who runs the site.", 503);
    }
    return `${remote.site}/${key}`;
  }
  await mkdir(mediaDir(), { recursive: true });
  await writeFile(path.join(/* turbopackIgnore: true */ mediaDir(), key), bytes, { flag: "wx" });
  return `/media/${key}`;
}

const notDeleted = (why: string) => new Refusal(`The picture was not deleted. ${why} If it keeps happening, tell the person who runs the site.`, 503);

/** Removes a picture. A path on this site that is not an upload is left alone; any other file it cannot remove is an error. */
export async function removeImage(url: string): Promise<void> {
  const key = url.slice(url.lastIndexOf("/") + 1);
  if (KEY.test(key) && url === `/media/${key}`) return rm(path.join(mediaDir(), key), { force: true });
  if (url.startsWith("/") && !url.startsWith("//")) return;
  const remote = r2();
  if (!remote || !KEY.test(key) || url !== `${remote.site}/${key}`) throw notDeleted("It is kept somewhere this site cannot reach with its present settings.");
  let problem: string | null;
  try {
    const res = await remote.send(key, { method: "DELETE" });
    problem = res.ok || res.status === 404 ? null : await fault(res);
  } catch (e) {
    problem = e instanceof Error ? e.message : "no answer";
  }
  if (problem) {
    console.error(`Picture storage did not delete a picture: ${problem}`);
    throw notDeleted("The picture store did not answer as it should. Try again in a few minutes.");
  }
  // Cloudflare may keep a copy for a year otherwise. This clears it when the pictures' address is in the site's zone.
  await purgePaths([url]);
}

/** The bytes of a picture kept on this machine, or null. */
export async function localImage(key: string): Promise<{ bytes: Buffer; type: ImageType } | null> {
  const ext = KEY.exec(key)?.[1];
  if (!ext) return null; // also keeps ../ out of the path
  const type = (Object.keys(EXTENSION) as ImageType[]).find((t) => EXTENSION[t] === ext)!;
  try {
    return { bytes: await readFile(path.join(mediaDir(), key)), type };
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
}
