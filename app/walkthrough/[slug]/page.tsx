import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Footer } from "@/components/Footer";
import { TrackOnce } from "@/components/Tracker";
import { WalkthroughExplorer } from "@/components/WalkthroughExplorer";
import { walkthroughs } from "@/data/walkthroughs";
import { SITE } from "@/lib/site";

type Params = { params: Promise<{ slug: string }> };

// Only addresses returned by generateStaticParams exist. Anything else is a real 404.
export const dynamicParams = false;

export function generateStaticParams() {
  return SITE.showDemoWalkthroughs ? walkthroughs.map((w) => ({ slug: w.slug })) : [];
}

const find = async ({ params }: Params) => {
  const { slug } = await params;
  return SITE.showDemoWalkthroughs ? walkthroughs.find((w) => w.slug === slug) : undefined;
};

export async function generateMetadata(props: Params): Promise<Metadata> {
  const w = await find(props);
  if (!w) return {};
  return {
    title: `${w.name} 3D walkthrough`,
    description: `An unofficial 3D model of ${w.name}, ${w.place}, built from the developer's published plans.`,
    alternates: { canonical: `/walkthrough/${w.slug}` },
  };
}

export default async function WalkthroughPage(props: Params) {
  const w = await find(props);
  if (!w) notFound();
  return (
    <>
      <aside aria-label="About this model">
        <p className="notice notice-own">
          This is an unofficial model built from the developer&rsquo;s published floor plan and master plan, not an official {w.owner} page. Room sizes are as
          printed; furniture, finishes and positions between rooms are indicative.
        </p>
      </aside>
      <main className="page">
        <div className="wk-head">
          <div>
            <h1>{w.name}</h1>
            <p className="muted">{w.place}</p>
          </div>
          <div>
            <div className="board">{w.price.value}</div>
            <p className="small muted">{w.price.note}</p>
          </div>
        </div>
        <p className="small wk-sources">
          Developer&rsquo;s originals:{" "}
          {w.sources.map((s, i) => <span key={s.url}>{i > 0 && ", "}<a href={s.url} rel="noopener">{s.name}</a></span>)}
        </p>
        <TrackOnce type="tool" meta={{ tool: "walkthrough" }} />
        <WalkthroughExplorer project={w} />
        <section className="section" style={{ marginTop: "2rem" }}>
          <h2>From the documents</h2>
          <dl className="facts">{w.facts.map((f) => <div key={f.label}><dt>{f.label}</dt><dd>{f.value}</dd></div>)}</dl>
        </section>
        <section className="section">
          <h2>How the model was made</h2>
          <ul className="wk-notes">{w.notes.map((n) => <li key={n}>{n}</li>)}</ul>
        </section>
      </main>
      <Footer />
    </>
  );
}
