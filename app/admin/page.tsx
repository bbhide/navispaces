import type { Metadata } from "next";
import Link from "next/link";
import { catalogueCounts, latestImport } from "@/lib/admin/dashboard";
import { actionName, PUBLIC_NAMES, REASON_NAMES } from "@/lib/admin/labels";
import { activity } from "@/lib/admin/staff";
import { HIDE_AFTER_DAYS, STALE_AFTER_DAYS } from "@/lib/publish";
import { gate, when } from "./_ui/gate";
import { Icon, type IconName } from "./_ui/Icon";

export const metadata: Metadata = { title: "Dashboard" };

const n = (v: number) => v.toLocaleString("en-IN");
const STATES = ["yes", "ready", "blocked"] as const;
const RESULT = { running: "Running now", done: "Finished", refused: "Refused", failed: "Failed" };
const SHORTCUTS: { href: string; name: string; icon: IconName }[] = [
  { href: "/admin/projects/new", name: "Add a project", icon: "plus" },
  { href: "/admin/spreadsheet", name: "Change many by spreadsheet", icon: "sheet" },
  { href: "/admin/review", name: "Review positions", icon: "review" },
  { href: "/admin/projects?pictures=no", name: "Projects with no pictures", icon: "projects" },
];

export default async function DashboardPage() {
  const { staff, refused } = await gate("data");
  if (refused) return refused;
  const admin = staff.role === "admin";
  // What others did is for admins. Everyone may see their own.
  const [c, run, { rows: recent }] = await Promise.all([catalogueCounts(), latestImport(), activity({ who: admin ? undefined : staff.email }, 1, 8)]);

  return (
    <>
      <section className="standing" aria-labelledby="standing">
        <h2 id="standing">{n(c.total)} {c.total === 1 ? "project" : "projects"}</h2>
        {c.total > 0 && <div className="line" aria-hidden="true">{STATES.map((s) => c[s] > 0 && <span key={s} className={`line-${s}`} style={{ flexGrow: c[s] }} />)}</div>}
        <ul className="counts">
          {STATES.map((s) => (
            <li key={s}><Link href={`/admin/projects?public=${s}`} prefetch={false}><i className={`line-${s}`} /><b>{n(c[s])}</b>{PUBLIC_NAMES[s]}</Link></li>
          ))}
          <li><Link href="/admin/projects?stale=yes" prefetch={false}><b>{n(c.stale)}</b>Going stale<span>Not checked for {STALE_AFTER_DAYS} days. Hidden at {HIDE_AFTER_DAYS}.</span></Link></li>
        </ul>
      </section>

      <div className="dash">
        <section>
          <h2>What is blocking them</h2>
          {c.reasons.length ? (
            <ul className="bars">
              {c.reasons.map((r) => (
                <li key={r.code}>
                  <Link href={`/admin/projects?reason=${r.code}`} prefetch={false}>{REASON_NAMES[r.code]}</Link>
                  <span className="bars-track" aria-hidden="true"><span style={{ width: `${(r.n / c.blocked) * 100}%` }} /></span>
                  <b>{n(r.n)}</b>
                </li>
              ))}
            </ul>
          ) : <p className="muted">Nothing. Every project is public or ready to publish.</p>}
          {c.reasons.length > 1 && <p className="small muted">A project can be blocked by more than one thing.</p>}
        </section>

        <div>
          <section>
            <h2>Shortcuts</h2>
            <ul className="shortcuts">{SHORTCUTS.map((s) => <li key={s.href}><Link href={s.href} prefetch={false}><Icon name={s.icon} />{s.name}</Link></li>)}</ul>
          </section>
          <section>
            <h2>Latest import</h2>
            {run ? (
              <>
                <p>
                  <span className={run.status === "done" ? "tag tag-ok" : run.status === "running" ? "tag" : "tag tag-stop"}>{RESULT[run.status]}</span>{" "}
                  {when(run.started_at)}, by {run.started_by}{run.dry_run && ". A dry run, so nothing was kept"}.
                </p>
                {run.refused_reason && <p className="small">{run.refused_reason}</p>}
                {run.status === "done" && <p>{n(run.registrations ?? 0)} registrations read, {n(run.created ?? 0)} new and {n(run.changed ?? 0)} changed. {n(run.projects_created ?? 0)} new projects.</p>}
              </>
            ) : <p className="muted">Nothing has been imported yet.</p>}
            <p><Link href="/admin/imports" prefetch={false}>See all imports</Link></p>
          </section>
        </div>
      </div>

      <section>
        <h2>{admin ? "Latest activity" : "What you did last"}</h2>
        {recent.length ? (
          <ol className="feed">
            {recent.map((r) => {
              const slug = /^project:(.+)$/.exec(r.target ?? "")?.[1];
              return (
                <li key={r.id}>
                  <p><b>{actionName(r.action)}</b>{slug && <> <Link href={`/admin/projects/${slug}`} prefetch={false}>{slug}</Link></>} <span className="small muted">{admin && `${r.who}, `}{when(r.at)}</span></p>
                </li>
              );
            })}
          </ol>
        ) : <p className="muted">Nothing yet.</p>}
        {admin && <p><Link href="/admin/activity" prefetch={false}>See all activity</Link></p>}
      </section>
    </>
  );
}
