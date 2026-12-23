import type { Metadata } from "next";
import Link from "next/link";
import { PageFrame } from "@/app/navi-mumbai/PageFrame";
import { RATES } from "@/lib/cost";
import { day, price, rupees } from "@/lib/format";
import { jsonLd } from "@/lib/seo";
import { RATES_CONFIRMED_ON, SITE } from "@/lib/site";
import { Calculator } from "./Calculator";
import { CALCULATOR_PATH, percent } from "./working";

export const metadata: Metadata = {
  title: "Stamp duty calculator Maharashtra: flats in Navi Mumbai",
  description: `Stamp duty at ${percent(RATES.stampDuty)}, registration and GST on a flat in Navi Mumbai, with the working line by line.`,
  alternates: { canonical: CALCULATOR_PATH },
};

export default function StampDutyPage() {
  return (
    <PageFrame trail={[{ name: "Navi Mumbai", path: "/" }, { name: "Stamp duty calculator", path: CALCULATOR_PATH }]}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={jsonLd({
          "@context": "https://schema.org", "@type": "WebApplication", name: "Stamp duty calculator", url: `${SITE.url}${CALCULATOR_PATH}`,
          applicationCategory: "FinanceApplication", operatingSystem: "Any", isAccessibleForFree: true,
        })}
      />
      <h1>Stamp duty calculator, Maharashtra</h1>
      <p>
        For a flat in Navi Mumbai this works out stamp duty at {percent(RATES.stampDuty)} of the agreement value
        ({percent(RATES.stampDutyWoman)} if registered in a woman&rsquo;s name) and registration at {percent(RATES.registration)},
        capped at {rupees(RATES.registrationCap)}. Other places in Maharashtra may charge differently.
      </p>
      {RATES_CONFIRMED_ON ? (
        <p>Rates confirmed by an accountant on {day(RATES_CONFIRMED_ON)}.</p>
      ) : (
        <p className="draft">
          <b>The tax and duty rates below are defaults for Navi Mumbai and are still to be confirmed.</b> Confirm the
          amounts before you pay.
        </p>
      )}
      <Calculator value={7500000} carpet={650} />

      <h2>The rates used</h2>
      <table>
        <thead><tr><th scope="col">Charge</th><th scope="col">Rate</th></tr></thead>
        <tbody>
          <tr><th scope="row">Stamp duty</th><td>{percent(RATES.stampDuty)} of the agreement value</td></tr>
          <tr><th scope="row">Stamp duty, woman buyer</th><td>{percent(RATES.stampDutyWoman)} of the agreement value</td></tr>
          <tr><th scope="row">Registration</th><td>{percent(RATES.registration)}, capped at {rupees(RATES.registrationCap)}</td></tr>
          <tr><th scope="row">GST, under construction</th><td>{percent(RATES.gst)}</td></tr>
          <tr>
            <th scope="row">GST, affordable and under construction</th>
            <td>{percent(RATES.gstAffordable)}, up to {price(RATES.affordablePrice)} and {RATES.affordableCarpet} sq ft carpet</td>
          </tr>
          <tr><th scope="row">GST, ready flat</th><td>None</td></tr>
        </tbody>
      </table>
      <p><Link href="/method">How the full all-in cost of a flat is worked out</Link></p>
    </PageFrame>
  );
}
