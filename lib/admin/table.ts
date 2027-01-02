/** The address of a list in the staff area holds its filters, order and page, so a list can be bookmarked or sent to someone. */
export type Params = Record<string, string>;

export const PAGE_SIZES = [25, 50, 100];
const USUAL_SIZE = 50;

/** The same list with something changed. Empty values are left out, and any change but of the page goes back to page 1. */
export function hrefWith(path: string, now: Params, change: Params = {}): string {
  const next = { ...now, page: "", ...change };
  const kept = Object.entries(next).filter(([k, v]) => v && !(k === "page" && v === "1") && !(k === "size" && v === String(USUAL_SIZE)));
  return kept.length ? `${path}?${new URLSearchParams(kept)}` : path;
}

export function readSize(v: string): number {
  return PAGE_SIZES.includes(Number(v)) ? Number(v) : USUAL_SIZE;
}

/** The page to show: the one asked for, or the last when the list has become shorter than that. */
export const clampPage = (page: number, size: number, total: number) => Math.min(page, Math.max(1, Math.ceil(total / size)));
