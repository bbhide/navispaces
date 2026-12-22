/**
 * For scripts that fall back to the embedded database in ./.data when nothing else is named. In production that would
 * make a new, empty database beside the real one and report success, so there it must be named. Call before opening it.
 */
export function requireDatabase(env = process.env) {
  if (env.NODE_ENV !== "production" || env.DATABASE_URL || env.DATA_DIR) return;
  console.error("This is production, and neither DATABASE_URL nor DATA_DIR is set, so it is not clear which database to use. Nothing was done.");
  process.exit(1);
}
