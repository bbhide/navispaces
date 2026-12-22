import { SHARE_SIZE, shareImage } from "@/app/projects/shareImage";
import { SITE } from "@/lib/site";

export const alt = `${SITE.name}: new projects in Navi Mumbai`;
export const size = SHARE_SIZE;
export const contentType = "image/png";

/** The picture for every page that has none of its own. */
export default function Image() {
  return shareImage({ title: "New projects in Navi Mumbai", line: "All-in cost, possession date and distance to the station" });
}
