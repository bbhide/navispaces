import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DocPage } from "@/app/guides/DocPage";
import { day } from "@/lib/format";
import { guideHtml, inlineHtml, visibleGuides } from "@/lib/guides";
import { jsonLd } from "@/lib/seo";
import { SITE } from "@/lib/site";

type Params = { params: Promise<{ slug: string }> };

// Only addresses returned by generateStaticParams exist. Anything else, drafts included, is a real 404.
export const dynamicParams = false;

export function generateStaticParams() {
  return visibleGuides().map((g) => ({ slug: g.slug }));
}

const find = async ({ params }: Params) => {
  const { slug } = await params;
  return visibleGuides().find((g) => g.slug === slug);
};

export async function generateMetadata(props: Params): Promise<Metadata> {
  const g = await find(props);
  if (!g) return {};
  return {
    title: g.title,
    description: g.description,
    alternates: { canonical: `/guides/${g.slug}` },
    ...(g.draft && { robots: { index: false, follow: false } }),
  };
}

export default async function GuidePage(props: Params) {
  const g = await find(props);
  if (!g) notFound();
  const url = `${SITE.url}/guides/${g.slug}`;
  const article = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: g.title,
    description: g.description,
    datePublished: g.date,
    dateModified: g.updated,
    author: { "@type": "Person", name: g.author },
    publisher: { "@type": "Organization", name: SITE.name, url: SITE.url },
    mainEntityOfPage: url,
  };
  return (
    <DocPage trail={[{ name: "Guides", path: "/guides" }, { name: g.title, path: `/guides/${g.slug}` }]}>
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd(article)} />
      {g.draft && <p className="doc-draft"><b>Draft.</b> Shown in development only.</p>}
      <article>
        <h1>{g.title}</h1>
        <p className="small muted">By {g.author}. Published {day(g.date)}, updated {day(g.updated)}.</p>
        <div dangerouslySetInnerHTML={{ __html: guideHtml(g.body) }} />
        <h2>Sources</h2>
        <ul>
          {g.sources.map((s) => <li key={s} dangerouslySetInnerHTML={{ __html: inlineHtml(s) }} />)}
        </ul>
      </article>
    </DocPage>
  );
}
