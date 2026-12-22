import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { listingMetadata } from "@/app/navi-mumbai/[node]/[filter]/meta";
import { AreaLinks } from "@/app/projects/AreaLinks";
import { listingFor, NodeListing } from "@/components/NodeListing";
import { pageNumber } from "@/lib/filters";

type Params = { params: Promise<{ node: string; filter: string; n: string }> };

// Not an address people see: next.config.ts serves it for ?page=2 and up, because a page that reads the query itself cannot be cached.
// Built on the first visit and kept; rebuilt at most once a minute, or at once after an admin save.
export const revalidate = 60;
export function generateStaticParams() {
  return [];
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { node, filter, n } = await params;
  return listingMetadata(node, filter, pageNumber(n));
}

export default async function FilterPageN({ params }: Params) {
  const { node, filter, n } = await params;
  const listing = await listingFor(node, filter, pageNumber(n));
  if (!listing) notFound();
  return <NodeListing listing={listing}><AreaLinks node={listing.node} filter={listing.filter} /></NodeListing>;
}
