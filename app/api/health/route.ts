import { readFile } from "node:fs/promises";
import path from "node:path";
import { allProjects } from "@/lib/catalog";
import { q } from "@/lib/db";
import { fromThisServer } from "@/lib/limits";
import { hasJobKey } from "@/lib/validate";

const NO_STORE = { "cache-control": "no-store" };

/** Asked every minute by the outside monitor and by deploy/update.sh, so it must never be answered from a cache. */
export const dynamic = "force-dynamic";

/** The nightly backup runs once a day; 26 hours leaves room for a slow one. */
const STALE_AFTER_HOURS = 26;
const QUERY_TIMEOUT_MS = 5000;

async function text(file: string): Promise<string | null> {
  try {
    return (await readFile(file, "utf8")).trim() || null;
  } catch {
    return null;
  }
}

/** A database that hangs is as broken as one that refuses, and the monitor needs an answer either way. */
async function inTime<T>(work: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("timed out")), QUERY_TIMEOUT_MS);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function databaseAnswers(): Promise<boolean> {
  try {
    await inTime(q("select 1"));
    return true;
  } catch (err) {
    // The reason stays in the server log: a connection error can name the database host.
    console.error("health: database query failed", err);
    return false;
  }
}

/** Invented projects or enquiries in the database in use. Null when it cannot be read. */
async function sampleData(): Promise<boolean | null> {
  try {
    const [row] = await q<{ sample: boolean }>(
      "select exists (select 1 from projects where sample) or exists (select 1 from leads where is_sample) as sample");
    return row.sample;
  } catch {
    return null;
  }
}

/** How many projects visitors can see. A site with none is up, and still wrong on a demo: deploy/update.sh looks. */
async function publicProjects(): Promise<number | null> {
  try {
    return (await inTime(allProjects())).length;
  } catch (err) {
    console.error("health: the catalogue could not be read", err);
    return null;
  }
}

/** The public answer is only whether the site works. The detail is for our own scripts. */
export async function GET(req: Request) {
  const ok = await databaseAnswers();
  // A late backup does not make the site unhealthy, so it does not change the status.
  const status = ok ? 200 : 503;
  if (!fromThisServer(req) && !hasJobKey(req)) return Response.json({ ok }, { status, headers: NO_STORE });

  // update.sh writes RELEASE into each release folder, which is the folder the app runs in.
  const commit = process.env.RELEASE_COMMIT || (await text(path.join(process.cwd(), "RELEASE")));
  const stamp = await text(process.env.BACKUP_STATUS_FILE || "/var/lib/navispaces-status/last-backup");
  const taken = stamp ? Date.parse(stamp) : NaN;
  const ageHours = Number.isNaN(taken) ? null : Math.round((Date.now() - taken) / 360_000) / 10;

  return Response.json(
    {
      ok,
      commit: commit ?? "unknown",
      database: process.env.DATABASE_URL ? "postgres" : "pglite",
      sampleData: ok ? await sampleData() : null,
      publicProjects: ok ? await publicProjects() : null,
      backup: { ageHours, stale: ageHours === null || ageHours > STALE_AFTER_HOURS },
    },
    { status, headers: NO_STORE },
  );
}
