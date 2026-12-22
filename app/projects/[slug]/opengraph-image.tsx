import { SHARE_SIZE, shareImage } from "@/app/projects/shareImage";
import { getProject, toCard } from "@/lib/catalog";
import { cardPrice, possessionText } from "@/lib/filters";

export const alt = "The project's name, area, price range and possession date";
export const size = SHARE_SIZE;
export const contentType = "image/png";
// As the page: made on the first request, and again when the project may have changed.
export const revalidate = 60;

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const p = await getProject((await params).slug);
  if (!p) return new Response("Not found", { status: 404 });
  return shareImage({
    title: p.name,
    line: `${p.nodeName}, Navi Mumbai${p.sample ? ". Sample project" : ""}`,
    strong: cardPrice(await toCard(p)) ?? "Registered project",
    foot: possessionText(p.status, p.possession),
  });
}
