import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { filtersFor, listingFor, NodeListing } from "@/components/NodeListing";
import { NODE_KEYS } from "@/lib/catalog";
import type { NodeKey } from "@/lib/types";

type Params = { params: Promise<{ node: string; filter: string }> };
// Only addresses returned by generateStaticParams exist. Anything else is a real 404.
export const dynamicParams = false;

/** Only filter pages with at least three projects are published. Anything else is a 404, not a thin page. */
export function generateStaticParams() {
  return NODE_KEYS.flatMap((node) => filtersFor(node).map((filter) => ({ node, filter })));
}

function valid(node: string, filter: string): node is NodeKey {
  return NODE_KEYS.includes(node as NodeKey) && filtersFor(node as NodeKey).includes(filter);
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { node, filter } = await params;
  if (!valid(node, filter)) return {};
  const l = listingFor(node, filter);
  return { title: l.title, description: l.description, alternates: { canonical: l.path } };
}

export default async function FilterPage({ params }: Params) {
  const { node, filter } = await params;
  if (!valid(node, filter)) notFound();
  return <NodeListing node={node} filter={filter} />;
}
