import type { Metadata } from "next";
import Link from "next/link";
import { DocPage } from "@/app/guides/DocPage";
import { SITE } from "@/lib/site";

export const metadata: Metadata = {
  title: "About",
  description: `Who runs ${SITE.name}, its MahaRERA agent registration, and how the site relates to developers.`,
  alternates: { canonical: "/about" },
};

export default function AboutPage() {
  return (
    <DocPage trail={[{ name: "About", path: "/about" }]}>
      <h1>About {SITE.name}</h1>
      <p>
        {SITE.name} lists new housing projects in Panvel, Kharghar and Ulwe, so that you can compare them by all-in cost,
        possession date and distance to the station.
      </p>

      <h2>Who runs the site</h2>
      <p>
        [Legal entity name to be confirmed]<br />
        [Registered address to be confirmed]
      </p>

      <h2>Agent registration</h2>
      <p>{SITE.agentRera}.</p>
      <p className="muted">The registration number will be shown here once it has been issued and added.</p>

      <h2>How the site relates to developers</h2>
      <ul>
        <li>{SITE.name} is not a developer&rsquo;s website, and it does not build or sell its own homes.</li>
        <li>A developer can pay for the 3D building explorer on its listing.</li>
        <li>Other commission or fees from developers: [to be confirmed].</li>
        <li>We do not pass your number to developers or other agents.</li>
        {SITE.showDemoWalkthroughs && <li>Walkthroughs made from a developer&rsquo;s published plans are marked as unofficial models.</li>}
      </ul>

      <h2>More</h2>
      <p>
        <Link href="/method">How we work out prices and all-in cost</Link>. <Link href="/privacy">Privacy notice and
        grievance contact</Link>. <Link href="/terms">Terms of use</Link>.
      </p>
    </DocPage>
  );
}
