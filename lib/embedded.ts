/*
 * Whether this process may use the embedded database (PGlite) and the invented projects. In production neither
 * happens by itself: with DATABASE_URL lost, the site would otherwise carry on, look healthy, show invented
 * projects and keep real people's enquiries in a file nobody looks at.
 */

/** `next build` keeps its database in memory and never answers a visitor, so it needs no permission. */
export const building = () => process.env.NEXT_PHASE === "phase-production-build";

const serving = () => process.env.NODE_ENV === "production" && !building();

/** Throws when no database is named and this is a production server. Asked at start-up and again on opening. */
export function requireDatabaseSetting(): void {
  if (process.env.DATABASE_URL || !serving() || process.env.ALLOW_EMBEDDED_DB === "1") return;
  throw new Error("DATABASE_URL is not set. Production does not use the built-in database unless ALLOW_EMBEDDED_DB=1 is set, which is for a demo only.");
}

/** Whether an empty embedded database may be filled with the invented projects. */
export const mayLoadSample = () => !serving() || process.env.ALLOW_SAMPLE === "1";

/** For instrumentation.ts: leaves with status 1 when the database setting is wrong. Kept here, not there, because
 * that file also has an Edge build, where process.exit does not exist. */
export function stopUnlessDatabaseSet(): void {
  try {
    requireDatabaseSetting();
  } catch (e) {
    console.error(`Stopped: ${e instanceof Error ? e.message : e}`);
    process.exit(1);
  }
}
