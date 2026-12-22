import type { Metadata } from "next";
import { listingFor } from "@/components/NodeListing";
import { allProjects } from "@/lib/catalog";
import { listingMeta } from "@/lib/seo";

/** Title, description, canonical address and indexing for a node or filter page. Empty when the address is a 404. */
export async function listingMetadata(node: string, filter?: string, page = 1): Promise<Metadata> {
  const [listing, projects] = await Promise.all([listingFor(node, filter, page), allProjects()]);
  return listing ? listingMeta({ ...listing, page }, projects) : {};
}
