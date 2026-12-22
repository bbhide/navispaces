import type { Metadata } from "next";
import Link from "next/link";
import { DocPage } from "@/app/guides/DocPage";
import { day } from "@/lib/format";
import { publishedGuides } from "@/lib/guides";

export const metadata: Metadata = {
  title: "Guides to buying a home in Navi Mumbai",
  description: "Plain guides to costs and charges when buying a new home in Navi Mumbai, each with an author, date and sources.",
  alternates: { canonical: "/guides" },
};

export default function GuidesPage() {
  const guides = publishedGuides();
  return (
    <DocPage trail={[{ name: "Guides", path: "/guides" }]}>
      <h1>Guides</h1>
      {guides.length === 0 ? (
        <p>No guides are published yet.</p>
      ) : (
        <ul className="doc-list">
          {guides.map((g) => (
            <li key={g.slug}>
              <h2 style={{ margin: "0 0 0.35rem" }}><Link href={`/guides/${g.slug}`}>{g.title}</Link></h2>
              <p style={{ margin: "0 0 0.25rem" }}>{g.description}</p>
              <p className="small muted" style={{ margin: 0 }}>By {g.author}. Updated {day(g.updated)}.</p>
            </li>
          ))}
        </ul>
      )}
    </DocPage>
  );
}
