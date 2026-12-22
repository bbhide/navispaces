import Link from "next/link";

/** Previous and next, keeping the filters in the address. */
export function Pager({ path, filters, page, more }: { path: string; filters: Record<string, string>; page: number; more: boolean }) {
  if (page === 1 && !more) return null;
  const to = (n: number) => `${path}?${new URLSearchParams({ ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v)), page: String(n) })}`;
  return (
    <nav className="admin-pages" aria-label="Pages">
      {page > 1 ? <Link className="btn btn-quiet btn-small" href={to(page - 1)}>Previous</Link> : <span />}
      <span className="small muted">Page {page}</span>
      {more ? <Link className="btn btn-quiet btn-small" href={to(page + 1)}>Next</Link> : <span />}
    </nav>
  );
}
