import { q } from "./db";
import { outlineFor, type Outline } from "./import/rules";
import type { NodeInfo } from "./types";

/** How long a server process may keep what it read. An admin save clears it at once; an import shows within this. */
export const TTL_MS = 60_000;

interface Entry { at: number; value: Promise<unknown> }
// On globalThis because Next can load this file once for pages and again for API routes, and a save in one must clear both.
const g = globalThis as unknown as { __catalogue?: Map<string, Entry> };
const store = () => (g.__catalogue ??= new Map());

/** Runs `load` at most once a minute per key. If a refresh fails, the last good answer is kept for another minute. */
export function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const old = store().get(key);
  if (old && Date.now() - old.at < TTL_MS) return old.value as Promise<T>;
  const entry: Entry = { at: Date.now(), value: load() };
  entry.value = (entry.value as Promise<T>).catch((e) => {
    if (old) {
      console.error(`Could not refresh ${key}; serving the last copy.`, e);
      return old.value;
    }
    if (store().get(key) === entry) store().delete(key);
    throw e;
  });
  store().set(key, entry);
  return entry.value as Promise<T>;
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
