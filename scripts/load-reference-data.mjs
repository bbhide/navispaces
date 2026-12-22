/**
 * The real places in data/places.json, from OpenStreetMap: stations, schools, colleges, hospitals and malls. They
 * have nothing to do with the invented projects, and taking those out leaves these. Used by scripts/load-reference.mjs
 * (every deploy runs it) and by lib/catalog.ts (by itself, on an embedded database).
 *
 * @typedef {<T = Record<string, unknown>>(text: string, params?: unknown[]) => Promise<T[]>} Query
 */

/**
 * Makes the table hold exactly the file: adds what is missing and drops what is no longer listed. Running it again
 * changes nothing.
 * @param {Query} q bound to a transaction
 * @param {any[]} places
 * @returns {Promise<{ added: number, removed: number }>}
 */
export async function loadPlaces(q, places) {
  if (!places.length) throw new Error("data/places.json is empty, so nothing was changed.");
  const rows = JSON.stringify(places);
  const listed = "jsonb_to_recordset($1::jsonb) as x(name text, kind text, lat float8, lon float8, mode text, line text)";
  const same = "(p.name, p.kind, p.lat, p.lon, p.mode, p.line) is not distinct from (x.name, x.kind, x.lat, x.lon, x.mode, x.line)";
  const removed = await q(`delete from places p where not exists (select 1 from ${listed} where ${same}) returning 1`, [rows]);
  const added = await q(
    `insert into places (name, kind, lat, lon, mode, line)
     select x.name, x.kind, x.lat, x.lon, x.mode, x.line from ${listed} where not exists (select 1 from places p where ${same}) returning 1`,
    [rows],
  );
  return { added: added.length, removed: removed.length };
}
