import type { Metadata } from "next";
import Link from "next/link";
import { Elevation } from "@/components/Elevation";
import { Footer } from "@/components/Footer";
import { SaveButton } from "@/components/SaveButton";
import { compareHref, COUNT_WORD, listNames, MAX_COMPARE } from "@/lib/compare";
import { hasCosts } from "@/lib/cost";
import { day, possessionLabel, price, rupees, statusLabel } from "@/lib/format";
import { credit, promotersOf } from "@/lib/publish";
import { savedList, type Saved } from "@/lib/saved";
import { currentLead } from "@/lib/session";
import type { Project } from "@/lib/types";
import { AlertsSetting, SavedSync, SignInButton } from "./SavedClient";
import "./saved.css";

export const metadata: Metadata = { title: "Saved projects", robots: { index: false, follow: false } };

export default async function SavedPage() {
  const lead = await currentLead();
  const list = lead ? await savedList(lead.id) : [];
  // The comparison rests on all-in costs, so only projects with asking prices can go into it.
  const comparable = list.flatMap((s) => (s.project && hasCosts(s.project) ? [s.slug] : [])).slice(0, MAX_COMPARE);
  return (
    <>
      <main className="page">
        <nav className="crumbs" aria-label="Breadcrumb"><Link href="/">Navi Mumbai</Link> / Saved</nav>
        <h1>Saved projects</h1>
        <SavedSync signedIn={Boolean(lead)} shown={list.map((s) => s.slug)} />
        {!lead ? (
          <div className="saved-out">
            <p>Save projects to keep them in one place and see when a price or possession date changes. Sign in with your mobile number to start.</p>
            <SignInButton />
          </div>
        ) : (
          <>
            <AlertsSetting on={lead.consent_alerts} />
            {list.length === 0 && <p className="muted">Nothing saved yet. Press Save on a project to add it here. <Link href="/">Browse projects</Link></p>}
            {comparable.length > 1 && (
              <p><Link className="btn btn-small" href={compareHref(comparable)}>Compare {COUNT_WORD[comparable.length]} of these</Link></p>
            )}
            <ul className="saved-list">
              {list.map((s) => <SavedCard key={s.slug} saved={s} />)}
            </ul>
          </>
        )}
      </main>
      <Footer />
    </>
  );
}

function priceLine(p: Project): string {
  if (p.configs.length) return `From ${price(Math.min(...p.configs.map((c) => c.price)))}${p.ratePerSqft ? `, ${rupees(p.ratePerSqft)} per sq ft` : ""}`;
  return "Asking price not listed";
}

function SavedCard({ saved: { slug, name, project: p, changes } }: { saved: Saved }) {
  return (
    <li className="saved-card">
      {p ? (
        <>
          <Elevation towers={p.towers} floors={p.floors} />
          <h2><Link href={`/projects/${slug}`}>{name}</Link></h2>
          <p className="muted small">{[credit({ developer: p.developer, promoter: listNames(promotersOf(p.phases)) }), p.nodeName].filter(Boolean).join(", ")}{p.sample && ". Sample data"}</p>
          <p className="card-price">{priceLine(p)}</p>
          <p>{p.status === "ready" || p.possession ? possessionLabel(p.status, p.possession) : `${statusLabel(p.status)}, possession date not known`}</p>
          {changes.length > 0 ? (
            <div className="saved-changes">
              <p><b>Changed since you saved it</b></p>
              <ul>{changes.map((c) => <li key={c}>{c}</li>)}</ul>
            </div>
          ) : (
            <p className="small muted">No price or possession change since you saved it.</p>
          )}
          {p.lastChecked && <p className="small muted">Last checked {day(p.lastChecked)}</p>}
        </>
      ) : (
        <>
          <h2>{name}</h2>
          <p className="muted">This project is not listed at the moment.</p>
        </>
      )}
      <SaveButton slug={slug} name={name} as="remove" />
    </li>
  );
}
