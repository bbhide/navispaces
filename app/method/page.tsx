import type { Metadata } from "next";
import { DocPage } from "@/app/guides/DocPage";
import { RATES } from "@/lib/cost";
import { day, price, rupees } from "@/lib/format";
import { HIDE_AFTER_DAYS, STALE_AFTER_DAYS } from "@/lib/publish";
import { RATES_CONFIRMED_ON, SITE } from "@/lib/site";

export const metadata: Metadata = {
  title: "How all-in cost is worked out",
  description: "Every line of the all-in cost, the rates used, where each price comes from and how often it is checked.",
  alternates: { canonical: "/method" },
};

// Read from the calculator's own rates, so this page cannot drift from what it charges.
const pc = (r: number) => `${Number((r * 100).toFixed(2))}%`;

export default function MethodPage() {
  return (
    <DocPage trail={[{ name: "Method", path: "/method" }]}>
      <h1>How all-in cost is worked out</h1>
      <p>
        The all-in cost is the base price of a flat plus the charges that usually appear later. It depends on the flat,
        the floor, whether you take parking and whose name it is registered in.
      </p>
      {RATES_CONFIRMED_ON ? (
        <p>Tax and duty rates confirmed by an accountant on {day(RATES_CONFIRMED_ON)}.</p>
      ) : (
        <p className="doc-draft">
          <b>The tax and duty rates below are defaults for Navi Mumbai and are still to be confirmed.</b> Confirm the
          amounts before you pay.
        </p>
      )}

      <h2>Line by line</h2>
      <table>
        <thead><tr><th scope="col">Line</th><th scope="col">How it is worked out</th></tr></thead>
        <tbody>
          <tr><th scope="row">Base price</th><td>The listed price of the flat on a low floor.</td></tr>
          <tr>
            <th scope="row">Floor rise</th>
            <td>
              The project&rsquo;s charge per sq ft, times the carpet area, times the number of chargeable floors. Counting
              starts at the project&rsquo;s first chargeable floor. Below it there is no charge.
            </td>
          </tr>
          <tr><th scope="row">Parking</th><td>The project&rsquo;s price for one covered space, if you take it.</td></tr>
          <tr>
            <th scope="row">Stamp duty</th>
            <td>
              {pc(RATES.stampDuty)} of the agreement value: 5% duty, 1% local body tax and 1% metro cess.
              {" "}{pc(RATES.stampDutyWoman)} if registered in a woman&rsquo;s name.
            </td>
          </tr>
          <tr>
            <th scope="row">Registration</th>
            <td>{pc(RATES.registration)} of the agreement value, capped at {rupees(RATES.registrationCap)}.</td>
          </tr>
          <tr>
            <th scope="row">GST</th>
            <td>
              {pc(RATES.gst)} of the agreement value for a new launch or a flat under construction.
              {" "}{pc(RATES.gstAffordable)} if the agreement value is {price(RATES.affordablePrice)} or less and the carpet
              area is {RATES.affordableCarpet} sq ft (60 sq m) or less. None on a ready flat.
            </td>
          </tr>
          <tr><th scope="row">Other charges</th><td>The project&rsquo;s society, legal and development charges.</td></tr>
        </tbody>
      </table>
      <p>
        <b>Agreement value</b> here means base price plus floor rise plus parking. The all-in cost is the agreement value
        plus stamp duty, registration, GST and other charges.
      </p>

      <h2>What it leaves out</h2>
      <ul>
        <li>Monthly maintenance, loan interest and lender fees, furniture and interiors.</li>
        <li>Ready-reckoner (government guideline) values: the calculator works from the agreement value only.</li>
        <li>Offers or discounts you negotiate.</li>
      </ul>
      <p>
        The EMI shown beside the calculator assumes a loan of 80% of the agreement value over 20 years at 8.5%. It is an
        illustration, not a loan offer.
      </p>

      <h2>Where prices come from</h2>
      <p>Each project page names the source of its prices and the date they were last checked.</p>
      <ul>
        {SITE.live ? (
          <>
            <li>Asking prices are entered by our staff, with the source and the date.</li>
            <li>Where we hold no asking price, the page shows what the project&rsquo;s MahaRERA record says and the date it was read.</li>
          </>
        ) : (
          <li>While the site is a prototype, the source is sample data and the figures are invented.</li>
        )}
        <li>Stations, schools and hospitals come from OpenStreetMap. Distances are straight-line.</li>
      </ul>

      <h2>How often prices are checked</h2>
      <p>
        The date on each project page is the date of its last check. A project not checked for {STALE_AFTER_DAYS} days is
        flagged to our staff. After {HIDE_AFTER_DAYS} days its page is hidden until it is checked again.
        {!SITE.live && " Sample projects in the prototype are not hidden."}
      </p>

      <h2>How to cite {SITE.name}</h2>
      <p>Name the site and the page, give the address, and give the &ldquo;checked&rdquo; date shown on the page. For example:</p>
      <p className="doc-draft">{SITE.name}, [page title], [page address], prices checked [date].</p>
    </DocPage>
  );
}
