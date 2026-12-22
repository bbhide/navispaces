import Link from "next/link";
import { SITE } from "@/lib/site";

export function Footer() {
  return (
    <footer className="foot">
      <p className="foot-tagline">{SITE.tagline.map((line) => <span key={line}>{line}</span>)}</p>
      <p>{SITE.agentRera}. Every project page shows the project&rsquo;s own MahaRERA number and QR code.</p>
      <p>
        <Link href="/about">About</Link> · <Link href="/method">How we work out costs</Link> · <Link href="/guides">Guides</Link> ·{" "}
        <Link href="/privacy">Privacy and grievances</Link> · <Link href="/terms">Terms</Link>
      </p>
      <p>Map data from OpenStreetMap contributors, tiles by OpenFreeMap. Stamp duty, registration and GST figures are estimates at standard rates.</p>
      <p><Link href="/desk">Sales desk</Link> (staff only in the build)</p>
    </footer>
  );
}
