import type { Metadata } from "next";
import Link from "next/link";
import { listAreas } from "@/lib/admin/areas";
import { PER_PAGE, reviewPage, STATES, trustedBatch, trustedBatches, type ReviewState } from "@/lib/import/review";
import { TRUST, type TrustCode } from "@/lib/import/rules";
import { checkStaff } from "@/lib/staff";
import { SaveButton } from "../_ui/SaveForm";
import { BatchReview } from "./BatchReview";
import { ReviewQueue } from "./ReviewQueue";
import "./review.css";

export const metadata: Metadata = { title: "Position review" };

const NAMES: Record<ReviewState, string> = { waiting: "Not trusted", trusted: "Trusted, to accept", accepted: "Accepted", rejected: "Rejected" };

export default async function ReviewPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!(await checkStaff("data")).ok) return null; // the layout says why
  const asked = await searchParams;
  if (typeof asked.area === "string") return <AreaBatch slug={asked.area} />;
  const state = STATES.find((s) => s === asked.state) ?? "waiting";
  const code = typeof asked.code === "string" && Object.hasOwn(TRUST, asked.code) ? (asked.code as TrustCode) : undefined;
  const page = Math.min(Math.max(1, Math.trunc(Number(asked.page)) || 1), 10_000);
  const [{ items, total, counts }, areas, batches] = await Promise.all([reviewPage({ state, code, page }), listAreas(), trustedBatches()]);

  // The map draws only what the import goes by. A draft drawn beside it would look as good as a confirmed outline.
  const nodes = areas.map((a) => (a.boundary_status === "confirmed" ? a : { ...a, boundary: null }));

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
        it and it falls inside a <Link href="/admin/areas">confirmed area outline</Link>. Saving an outline
        works this out again by itself. No project is shown to the public until someone accepts its position.
      </p>
      {batches.length > 0 && (
        <section>
          <h2>Ready to accept together</h2>
          <p>These passed every rule. You see a sample on the map before you accept an area&apos;s. Everything else below is looked at one at a time.</p>
          <ul>
            {batches.map((b) => (
              <li key={b.slug}><Link href={`/admin/review?area=${b.slug}`} prefetch={false}>{b.n.toLocaleString("en-IN")} trusted positions in {b.name}</Link></li>
            ))}
          </ul>
        </section>
      )}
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

async function AreaBatch({ slug }: { slug: string }) {
  const batch = await trustedBatch(slug);
  return (
    <>
      <p className="small"><Link href="/admin/review" prefetch={false}>Position review</Link></p>
      <h1>Accept trusted positions</h1>
      {batch ? <BatchReview key={batch.key} batch={batch} /> : (
        <p className="muted review-none">No trusted positions are waiting in this area. It needs a <Link href="/admin/areas" prefetch={false}>confirmed outline</Link>, or they have all been accepted.</p>
      )}
    </>
  );
}
