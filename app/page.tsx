import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Footer } from "@/components/Footer";
import { Search } from "@/components/Search";
import { allCards } from "@/lib/catalog";
import { listNames } from "@/lib/compare";
import { NO_FILTER, pageHref, pageNumber, pageOf, priceRange } from "@/lib/filters";
import { allNodes } from "@/lib/nodes";
import { noindex } from "@/lib/seo";

type Props = { searchParams: Promise<{ page?: string | string[] }> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const page = pageNumber((await searchParams).page);
  return page > 1 ? { title: `New projects in Navi Mumbai, page ${page}`, alternates: { canonical: pageHref("/", page) }, ...noindex() } : { alternates: { canonical: "/" } };
}

/**
 * Rendered per visit, from the copy of the catalogue held in memory: it reads ?page=, and being built with the
 * release would freeze whatever the build machine's database held.
 */
export default async function Home({ searchParams }: Props) {
  const [cards, areas, query] = await Promise.all([allCards(), allNodes(), searchParams]);
  const part = pageOf(cards, pageNumber(query.page));
  if (!part) notFound();
  const where = areas.length > 0 && areas.length <= 3 ? listNames(areas.map((a) => a.name)) : "Navi Mumbai";
  return (
    <>
      <main>
        <Search
          key={part.page} cards={part.items} total={cards.length} range={priceRange(cards)} path="/" page={part.page} pages={part.pages}
          initial={NO_FILTER} heading={`New flats in ${where}`} areas={areas.map(({ slug, name }) => ({ slug, name }))}
        />
      </main>
      <Footer />
    </>
  );
}
