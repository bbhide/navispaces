import { statSync } from "node:fs";
import path from "node:path";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FurnishedTour, type PlanRoom } from "@/components/FurnishedTour";
import { walkthroughs } from "@/data/walkthroughs";
import { SITE } from "@/lib/site";

type Params = { params: Promise<{ slug: string; tour: string }> };

// Only addresses returned by generateStaticParams exist. Anything else is a real 404.
export const dynamicParams = false;

export function generateStaticParams() {
  if (!SITE.showDemoWalkthroughs) return [];
  return walkthroughs.flatMap((w) => w.floor.flats.filter((f) => f.tour).map((f) => ({ slug: w.slug, tour: f.tour!.slug })));
}

const find = async ({ params }: Params) => {
  const { slug, tour } = await params;
  const w = SITE.showDemoWalkthroughs ? walkthroughs.find((x) => x.slug === slug) : undefined;
  const flat = w?.floor.flats.find((f) => f.tour?.slug === tour);
  return w && flat?.tour ? { w, flat, tour: flat.tour } : null;
};

export async function generateMetadata(props: Params): Promise<Metadata> {
  const found = await find(props);
  if (!found) return {};
  const { w, flat } = found;
  return {
    title: `${flat.type} furnished walkthrough, ${w.name}`,
    description: `An unofficial furnished 3D walkthrough of the ${flat.type} at ${w.name}, built from the developer's published floor plan.`,
    robots: { index: false, follow: false },
  };
}

/** The furnished walkthrough is a self-contained page of its own, so it runs in a frame under the site's header. */
export default async function FurnishedTourPage(props: Params) {
  const found = await find(props);
  if (!found) notFound();
  const { w, flat, tour } = found;
  // Read once at build time: the page is static.
  const bytes = statSync(path.join(process.cwd(), "public", tour.file)).size;
  const plan: PlanRoom[] = (flat.unit?.rooms ?? []).map((r) => ({ id: r.id, boxes: r.rects.map(([x0, z0, x1, z1]) => [x0, z0, x1 - x0, z1 - z0]) }));
  const all = plan.flatMap((r) => r.boxes);
  const left = Math.min(...all.map((b) => b[0])) - 0.3, top = Math.min(...all.map((b) => b[1])) - 0.3;
  const right = Math.max(...all.map((b) => b[0] + b[2])) + 0.3, bottom = Math.max(...all.map((b) => b[1] + b[3])) + 0.3;
  const round = (v: number) => Math.round(v * 100) / 100;
  return (
    <main className="furnished">
      <p className="notice notice-own">
        <span className="notice-short">Unofficial model, not a {w.owner} page. Furniture and finishes are illustrative.</span>
        <span className="notice-full">
          This is an unofficial model, not an official {w.owner} page. Room sizes are as printed on the developer&rsquo;s floor plan; furniture, finishes,
          lighting and the view outside are illustrative.
        </span>
      </p>
      <div className="furnished-bar">
        <h1>{flat.type}, apartment {flat.no}</h1>
        <Link href={`/walkthrough/${w.slug}`}>Back<span> to {w.name}</span></Link>
      </div>
      <FurnishedTour file={tour.file} bytes={bytes} name={flat.type} facts={tour.facts} plan={plan} view={[left, top, right - left, bottom - top].map(round).join(" ")} />
    </main>
  );
}
