import type { Metadata } from "next";
import Link from "next/link";
import { PER_PAGE, reviewPage, STATES, type ReviewState } from "@/lib/import/review";
import { TRUST, type TrustCode } from "@/lib/import/rules";
import { adminNodes } from "@/lib/nodes";
import { checkStaff } from "@/lib/staff";
import { SaveButton } from "../_ui/SaveForm";
import { ReviewQueue } from "./ReviewQueue";
import "./review.css";

export const metadata: Metadata = { title: "Position review" };

const NAMES: Record<ReviewState, string> = { waiting: "Not trusted", trusted: "Trusted, to accept", accepted: "Accepted", rejected: "Rejected" };

export default async function ReviewPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!(await checkStaff("data")).ok) return null; // the layout says why
  const asked = await searchParams;
  const state = STATES.find((s) => s === asked.state) ?? "waiting";
  const code = typeof asked.code === "string" && Object.hasOwn(TRUST, asked.code) ? (asked.code as TrustCode) : undefined;
  const page = Math.min(Math.max(1, Math.trunc(Number(asked.page)) || 1), 10_000);
  const [{ items, total, counts }, nodes] = await Promise.all([reviewPage({ state, code, page }), adminNodes()]);

  const href = (s: ReviewState, c?: string, p = 1) => `/admin/review?${new URLSearchParams({ state: s, ...(c && { code: c }), ...(p > 1 && { page: String(p) }) })}`;
  const count = (s: ReviewState) => counts.filter((x) => x.state === s).reduce((n, x) => n + x.n, 0).toLocaleString("en-IN");
  const pages = Math.max(1, Math.ceil(total / PER_PAGE));

  return (
    <>
      <div className="admin-head">
        <h1>Position review</h1>
        <SaveButton url="/api/admin/review/recheck" label="Check all again" done="Checked again." quiet />
      </div>
      <p>
        The register&apos;s map pins are worked out from addresses, and many are wrong. A pin is trusted only when few other projects share
        it and it falls inside a <Link href="/admin/areas">confirmed area outline</Link>. After confirming an outline, check all again. No
        project is shown to the public until someone accepts its position.
      </p>
      <nav className="admin-jump" aria-label="Queue">
        {STATES.map((s) => <Link key={s} href={href(s)} prefetch={false} aria-current={s === state ? "page" : undefined}>{NAMES[s]} ({count(s)})</Link>)}
      </nav>
      {state === "waiting" && (
        <nav className="admin-jump" aria-label="Why not trusted">
          {counts.filter((c) => c.state === "waiting" && c.code).map((c) => (
            <Link key={c.code} href={href(state, c.code!)} prefetch={false} aria-current={c.code === code ? "page" : undefined}>
              {TRUST[c.code!]} ({c.n.toLocaleString("en-IN")})
            </Link>
          ))}
        </nav>
      )}
      {items.length ? (
        // A new list starts the map and the choice again.
        <ReviewQueue key={items.map((i) => i.id).join()} items={items} state={state} nodes={nodes} />
      ) : <p className="muted review-none">Nothing here.</p>}
      <div className="admin-pages">
        {page > 1 ? <Link href={href(state, code, page - 1)} prefetch={false}>Previous</Link> : <span />}
        <span className="small muted">Page {page} of {pages}</span>
        {page < pages ? <Link href={href(state, code, page + 1)} prefetch={false}>Next</Link> : <span />}
      </div>
    </>
  );
}
