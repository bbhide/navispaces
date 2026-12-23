import Link from "next/link";
import { SITE } from "@/lib/site";
import { SiteLink } from "./SiteLink";

export function Footer() {
  return (
    <footer className="foot">
      <p className="foot-tagline">{SITE.tagline.map((line) => <span key={line}>{line}</span>)}</p>
      <p>{SITE.agentRera}. Every project page shows the project&rsquo;s own MahaRERA number and QR code.</p>
      <p>
        <Link href="/navi-mumbai">New projects by area</Link> ·{" "}
        <Link href="/tools/stamp-duty-calculator-maharashtra">Stamp duty calculator</Link>
      </p>
      <p>
        <Link href="/about">About</Link> · <Link href="/method">How we work out costs</Link> · <Link href="/guides">Guides</Link> ·{" "}
        <Link href="/privacy">Privacy and grievances</Link> · <Link href="/terms">Terms</Link>
      </p>
      <p>Map data from OpenStreetMap contributors, tiles by OpenFreeMap. Stamp duty, registration and GST figures are estimates at standard rates.</p>
      {/* Staff have the address. Buyers have no use for it. */}
      {!SITE.live && <p><SiteLink href="/desk">Sales desk</SiteLink> (staff only in the build)</p>}
    </footer>
  );
}
