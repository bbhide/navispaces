import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { listingFor, NodeListing } from "@/components/NodeListing";
import { NODE_KEYS } from "@/lib/catalog";
import type { NodeKey } from "@/lib/types";

type Params = { params: Promise<{ node: string }> };
// Only addresses returned by generateStaticParams exist. Anything else is a real 404.
export const dynamicParams = false;

export function generateStaticParams() {
  return NODE_KEYS.map((node) => ({ node }));
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { node } = await params;
  if (!NODE_KEYS.includes(node as NodeKey)) return {};
  const l = listingFor(node as NodeKey);
  return { title: l.title, description: l.description, alternates: { canonical: l.path } };
}

export default async function NodePage({ params }: Params) {
  const { node } = await params;
  if (!NODE_KEYS.includes(node as NodeKey)) notFound();
  return <NodeListing node={node as NodeKey} />;
}
