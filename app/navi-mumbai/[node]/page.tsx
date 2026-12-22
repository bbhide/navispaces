import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { listingMetadata } from "@/app/navi-mumbai/[node]/[filter]/meta";
import { AreaLinks } from "@/app/projects/AreaLinks";
import { listingFor, NodeListing } from "@/components/NodeListing";

type Params = { params: Promise<{ node: string }> };

// An unknown node is a real 404: nothing is sent before the check, and there is no loading.tsx to start a stream.
// Built on the first visit and kept; rebuilt at most once a minute, or at once after an admin save.
export const revalidate = 60;
export function generateStaticParams() {
  return [];
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { node } = await params;
  return listingMetadata(node);
}

export default async function NodePage({ params }: Params) {
  const { node } = await params;
  const listing = await listingFor(node);
  if (!listing) notFound();
  return <NodeListing listing={listing}><AreaLinks node={listing.node} filter={listing.filter} /></NodeListing>;
}
