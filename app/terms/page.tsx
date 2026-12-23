import type { Metadata } from "next";
import Link from "next/link";
import { DocPage, LegalDraft } from "@/app/guides/DocPage";
import { COMPANY, SITE } from "@/lib/site";

export const metadata: Metadata = {
  title: "Terms of use",
  description: `The terms for using ${SITE.name}. Prices are indicative and should be confirmed before you pay.`,
  alternates: { canonical: "/terms" },
};

export default function TermsPage() {
  return (
    <DocPage trail={[{ name: "Terms of use", path: "/terms" }]}>
      <h1>Terms of use</h1>
      <LegalDraft updated="23 December 2026" />
      <p>
        {SITE.name} is run by {COMPANY.legalName}, {COMPANY.address}. By using the
        site you accept these terms.
      </p>

      {!SITE.live && (
        <>
          <h2>Sample data while the site is a prototype</h2>
          <p>
            While a banner at the top of the page says the site is a prototype, the projects and prices shown are sample
            data. Project names, prices and registration numbers are invented. Do not make any decision or payment based
            on them.
          </p>
        </>
      )}

      <h2>What the site is for</h2>
      <p>
        {SITE.name} helps you look at new housing projects in Navi Mumbai and compare them. It is information, not an
        offer to sell, a booking, or legal, tax or financial advice.
      </p>

      <h2>Prices are indicative</h2>
      <ul>
        <li>Prices and availability can change after the date they were checked.</li>
        <li>
          Stamp duty, registration and GST are estimates at default rates. See <Link href="/method">how the all-in cost
          is worked out</Link>.
        </li>
        <li>EMI, rent and yield figures are estimates. A lender and the market may give different numbers.</li>
        <li>Distances are straight-line. 3D views, drawings and walkthroughs are illustrative.</li>
      </ul>
      <p>
        Before you pay anything, confirm the price and charges in writing with the developer, and check the project on the
        MahaRERA website.
      </p>

      <h2>Using the site</h2>
      <ul>
        <li>Sign in only with a mobile number that is yours.</li>
        <li>Do not try to break into the site, overload it, or collect other people&rsquo;s data from it.</li>
        <li>You may quote figures from the site if you name {SITE.name}, link the page and give the date.</li>
        <li>Map data belongs to OpenStreetMap contributors and is used under their licence.</li>
      </ul>

      <h2>Your data</h2>
      <p>The <Link href="/privacy">privacy notice</Link> says what we collect and how to delete it.</p>

      <h2>Contact and complaints</h2>
      <p>
        Grievance officer: {COMPANY.grievanceOfficer}<br />
        Email: {COMPANY.grievanceEmail}
      </p>
    </DocPage>
  );
}
