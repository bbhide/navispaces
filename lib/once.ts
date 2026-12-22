const kept = new WeakMap<object, Map<string, unknown>>();

/**
 * Works `make` out once for each `source`. The catalogue hands out the same arrays until it is read again, so lists
 * made from the whole of it (near a station, by developer, rates by area) are made once per reading, not on every
 * page that links to one. The result is shared: callers must not change it.
 */
export function once<T>(source: object, name: string, make: () => T): T {
  let made = kept.get(source);
  if (!made) kept.set(source, (made = new Map()));
  if (!made.has(name)) made.set(name, make());
  return made.get(name) as T;
}
