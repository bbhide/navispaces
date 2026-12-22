import { q } from "./db";
import { outlineFor, type Outline } from "./import/rules";
import type { NodeInfo } from "./types";

/** How old a copy may be before it is read again. An admin save clears it at once; an import shows within about this. */
export const TTL_MS = 60_000;

interface Entry { at: number; value: Promise<unknown>; refreshing?: boolean }
// On globalThis because Next can load this file once for pages and again for API routes, and a save in one must clear both.
const g = globalThis as unknown as { __catalogue?: Map<string, Entry> };
const store = () => (g.__catalogue ??= new Map());

/**
 * Only the first read waits for `load`. After a minute the next caller still gets the copy held, and one refresh
 * runs behind it, so no visitor waits for a reload. A failed refresh keeps the copy for another minute.
 */
export function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const old = store().get(key);
  if (!old) {
    const entry: Entry = { at: Date.now(), value: load() };
    entry.value = (entry.value as Promise<T>).catch((e) => {
      if (store().get(key) === entry) store().delete(key);
      throw e;
    });
    store().set(key, entry);
    return entry.value as Promise<T>;
  }
  if (!old.refreshing && Date.now() - old.at >= TTL_MS) {
    old.refreshing = true;
    load().then(
      (value) => {
        // Not if it was cleared meanwhile: what this read may be from before the save that cleared it.
        if (store().get(key) === old) store().set(key, { at: Date.now(), value: Promise.resolve(value) });
      },
      (e) => {
        console.error(`Could not refresh ${key}; serving the last copy.`, e);
        old.at = Date.now();
        old.refreshing = false;
      },
    );
  }
  return old.value as Promise<T>;
}

export function clearCached() {
  store().clear();
}

/** Every node, published or not, straight from the database. For admin and the import. */
export function adminNodes(): Promise<NodeInfo[]> {
  return q<NodeInfo>("select slug, name, lat, lon, boundary, published from nodes order by sort, name");
}

/** Published nodes in display order. */
export async function allNodes(): Promise<NodeInfo[]> {
  return (await cached("nodes", adminNodes)).filter((n) => n.published);
}

/** A published node, or undefined. */
export async function getNode(slug: string): Promise<NodeInfo | undefined> {
  return (await allNodes()).find((n) => n.slug === slug);
}

/**
 * The node whose confirmed outline holds this point, published or not. Null when none does: never guess from the
 * nearest, and never from a draft outline. Where two hold it, the smaller one, as the import decides it.
 */
export async function nodeForPoint(p: { lat: number; lon: number }): Promise<NodeInfo | null> {
  const [nodes, outlines] = await Promise.all([
    cached("nodes", adminNodes),
    cached("outlines", () => q<Outline>("select slug, boundary, true as confirmed from nodes where boundary is not null and boundary_status = 'confirmed' order by sort, slug")),
  ]);
  const slug = outlineFor(p, outlines)?.slug;
  return nodes.find((n) => n.slug === slug) ?? null;
}
