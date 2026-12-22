import { pageHref } from "@/lib/filters";
import "./search.css";

/**
 * Plain links to the pages of a list, so search engines and people without JavaScript can reach every project.
 * They are full page loads on purpose: ?page= is mapped to a cached page by a rewrite in next.config.ts.
 */
export function Pager({ path, page, pages, className = "" }: { path: string; page: number; pages: number; className?: string }) {
  if (pages < 2) return null;
  return (
    <nav className={`pager ${className}`} aria-label="Pages of projects">
      {page > 1 && <a href={pageHref(path, page - 1)} rel="prev">Previous page</a>}
      <span className="muted">Page {page} of {pages}</span>
      {page < pages && <a href={pageHref(path, page + 1)} rel="next">Next page</a>}
    </nav>
  );
}
