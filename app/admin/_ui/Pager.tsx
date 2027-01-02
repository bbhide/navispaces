import Link from "next/link";
import type { ReactNode } from "react";
import { hrefWith, PAGE_SIZES, type Params } from "@/lib/admin/table";

const n = (v: number) => v.toLocaleString("en-IN");

/** "1 to 50 of 1,034" */
export function Range({ page, size, total }: { page: number; size: number; total: number }) {
  return <span className="pager-range">{total ? `${n((page - 1) * size + 1)} to ${n(Math.min(page * size, total))} of ${n(total)}` : "None"}</span>;
}

/** The foot of a list. The links keep the filters and order in the address. Without `sizes`, the page length is fixed. */
export function Pager({ path, params, page, size, total, sizes }: { path: string; params: Params; page: number; size: number; total: number; sizes?: boolean }) {
  if (!total) return null;
  const last = Math.ceil(total / size);
  const kept = { ...params, size: String(size) };
  const step = (to: number, name: string): ReactNode =>
    to >= 1 && to <= last
      ? <Link className="btn btn-quiet btn-small" href={hrefWith(path, kept, { page: String(to) })} prefetch={false}>{name}</Link>
      : <span className="btn btn-quiet btn-small" aria-disabled="true">{name}</span>;
  return (
    <nav className="pager" aria-label="Pages">
      <Range page={page} size={size} total={total} />
      {sizes && total > PAGE_SIZES[0] && (
        <span className="pager-sizes">Rows on a page
          {PAGE_SIZES.map((s) => <Link key={s} href={hrefWith(path, kept, { size: String(s) })} prefetch={false} scroll={false} aria-current={s === size ? "true" : undefined}>{s}</Link>)}
        </span>
      )}
      {last > 1 && <span className="pager-steps">{step(page - 1, "Previous")}{step(page + 1, "Next")}</span>}
    </nav>
  );
}
