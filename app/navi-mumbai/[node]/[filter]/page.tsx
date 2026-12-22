import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { listingMetadata } from "@/app/navi-mumbai/[node]/[filter]/meta";
import { AreaLinks } from "@/app/projects/AreaLinks";
import { listingFor, NodeListing } from "@/components/NodeListing";

type Params = { params: Promise<{ node: string; filter: string }> };

// Only filters with at least three projects have a page. Anything else is a 404, not a thin page.
// Built on the first visit and kept; rebuilt at most once a minute, or at once after an admin save.
export const revalidate = 60;
export function generateStaticParams() {
  return [];
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { node, filter } = await params;
  return listingMetadata(node, filter);
}

export default async function FilterPage({ params }: Params) {
  const { node, filter } = await params;
  const listing = await listingFor(node, filter);
  if (!listing) notFound();
  return <NodeListing listing={listing}><AreaLinks node={listing.node} filter={listing.filter} /></NodeListing>;
}
