import Link from "next/link";
import { Footer } from "@/components/Footer";
import { breadcrumbs, jsonLd } from "@/lib/seo";
import "./doc.css";

/** The frame shared by the pages that are mostly words: breadcrumbs, one readable column, footer. */
export function DocPage({ trail, children }: { trail: { name: string; path: string }[]; children: React.ReactNode }) {
  const all = [{ name: "Navi Mumbai", path: "/" }, ...trail];
  return (
    <>
      <main className="page doc">
        <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd(breadcrumbs(all))} />
        <nav className="crumbs" aria-label="Breadcrumb">
          {all.slice(0, -1).map((c) => (
            <span key={c.path}><Link href={c.path}>{c.name}</Link> / </span>
          ))}
          {all.at(-1)!.name}
        </nav>
        {children}
      </main>
      <Footer />
    </>
  );
}

export function LegalDraft({ updated }: { updated: string }) {
  return (
    <p className="doc-draft">
      <b>Draft, awaiting legal review.</b> Last updated {updated}.
    </p>
  );
}
