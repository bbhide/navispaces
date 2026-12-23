import type { Metadata } from "next";
import Link from "next/link";
import { DocPage, LegalDraft } from "@/app/guides/DocPage";
import { CONSENT_WORDING } from "@/lib/session";
import { COMPANY, SITE } from "@/lib/site";

export const metadata: Metadata = {
  title: "Privacy notice",
  description: `What ${SITE.name} collects, why, how long it is kept, and how to see it, change your choices or delete it.`,
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPage() {
  return (
    <DocPage trail={[{ name: "Privacy notice", path: "/privacy" }]}>
      <h1>Privacy notice</h1>
      <LegalDraft updated="23 December 2026" />
      <p>
        This page says what {SITE.name} collects, why, and what you can do about it. {SITE.name} is run by
        {COMPANY.legalName}, {COMPANY.address}.
      </p>

      <h2>You can browse without signing in</h2>
      <p>Prices, maps and comparisons are open to everyone. You do not need to give a name or a number to see them.</p>

      <h2>Your mobile number</h2>
      <p>
        We ask for your mobile number when you want a cost sheet, a call back or a WhatsApp chat, or when you choose to
        sign in. We check it with a one-time code. The number is how you sign in, and how we reach you if you ask us to.
        We do not pass your number to developers or other agents.
      </p>
      <p>
        When codes are sent by text message, an SMS provider, {COMPANY.smsProvider}, receives your number to deliver them. To
        stop misuse of codes, we keep a scrambled (hashed) record of the number and network address that asked for one,
        for about two days. We also keep, for about the same time, a count of activity against a hashed network
        address, so that one connection cannot flood the site. We do not store the address itself in our database. We
        may also use Cloudflare Turnstile to check that a person, not a program, is asking.
      </p>

      <h2>Your two choices</h2>
      <p>When you sign in you see two boxes. Both are empty to start with, and both are optional.</p>
      <ul>
        <li>&ldquo;{CONSENT_WORDING.contact}&rdquo;</li>
        <li>&ldquo;{CONSENT_WORDING.alerts}&rdquo;</li>
      </ul>
      <p>
        We keep a record of each choice, the words you were shown and when you made it. If you agree to calls or
        WhatsApp, our sales team can contact you for seven days after your last enquiry. After that they wait until you
        ask again.
      </p>
      <p>
        Our sales team can add a status and notes to your record. If you ask for a call back, staff are alerted by email,
        without your number in the message. We keep a log of what staff do with records. It refers to you by an internal
        ID, not your number, and is kept even if you delete your data.
      </p>
      {COMPANY.crmProvider && (
        <p>
          Our sales team works in a customer management service, {COMPANY.crmProvider}. If you have agreed to calls or
          WhatsApp and have made an enquiry, it receives your number, the projects you looked at, how interested you
          seem, whether you asked for a call back or a cost sheet, and when you first and last used this site. If you
          withdraw your consent, delete your data here, or your seven days end, we tell it that you must not be
          contacted.
        </p>
      )}

      <h2>Saved projects and alerts</h2>
      <p>
        When you are signed in you can save a project. We store your saved list with your number. If you also agree to
        alerts, a change in the price or possession date of a saved project is sent to you on WhatsApp, and a WhatsApp
        provider, {COMPANY.whatsappProvider}, receives your number to deliver it. We keep a record of each alert: the project, what
        changed and whether and when it was sent. &ldquo;Delete my data&rdquo; removes your saved list and these records.
      </p>

      <h2>Activity on this site</h2>
      <p>
        We give your browser a random ID in a cookie. It does not hold your name or number. Against that ID we record:
      </p>
      <ul>
        <li>project pages you open, and whether one stays on screen for a minute</li>
        <li>
          how long you spend reading a project page. We count only while the page is in front of you and you are using it,
          up to 30 minutes a day for each project
        </li>
        <li>
          which tools you use on a project page: the cost calculator, building explorer, map, price history, pictures,
          nearby places, MahaRERA record and walkthrough
        </li>
        <li>projects you compare</li>
        <li>projects you save</li>
        <li>search filters you choose, including words you type in the search box</li>
        <li>whether you open the rent and yield figures</li>
        <li>cost sheets you open, with the flat and floor</li>
        <li>call back and WhatsApp requests, and sign-ins</li>
      </ul>
      <p>
        We use this to see which projects and features are useful, and so that our sales team knows what you were looking
        at when you ask them to call. They also use it, including your reading time and the tools you used, to judge how
        interested you are in each project and to decide who to contact. <b>When you sign in, the activity from this browser is joined to your number,
        including what you did before you signed in.</b> Our sales team can see it.
      </p>

      <h2>Other things stored in your browser</h2>
      <ul>
        <li>The random ID cookie lasts for up to one year.</li>
        <li>A second cookie keeps you signed in, for 60 days from your last visit.</li>
        <li>
          When you ask for a sign-in code, a short-lived cookie marks your browser, so that only it can use the code. It
          lasts 30 minutes and is removed once you sign in.
        </li>
        <li>Your compare list is saved on your own device.</li>
      </ul>

      <h2>Google Analytics and Microsoft Clarity</h2>
      <p>The live site uses two outside services to measure how it is used. Both set their own cookies.</p>
      <ul>
        <li>
          <b>Google Analytics</b> (loaded through the Google tag) counts visits and shows which pages people use and
          where they came from. We also tell it when someone signs in or asks for a call back, and for which project. We
          do not send it your number.
        </li>
        <li>
          <b>Microsoft Clarity</b> records how pages are used, such as clicks and scrolling, so that we can play a visit
          back and find what is confusing. The sign-in box is masked in these recordings.
        </li>
      </ul>
      <p>
        Neither is loaded on the pages our staff use. Google and Microsoft handle this data under their own privacy
        terms. You can block or clear their cookies in your browser settings.
      </p>
      <p>
        As with most websites, the servers and network services that deliver the site and its maps receive technical
        details such as your IP address and browser type.
      </p>

      <h2>How long we keep it</h2>
      <table>
        <thead><tr><th scope="col">What</th><th scope="col">How long</th></tr></thead>
        <tbody>
          <tr><th scope="row">Activity not linked to a number</th><td>90 days</td></tr>
          <tr><th scope="row">An account with no activity from you or notes from our sales team</th><td>Deleted after 24 months</td></tr>
          <tr><th scope="row">Backups</th><td>35 days, so deleted data can remain in a backup for up to that long</td></tr>
        </tbody>
      </table>

      <h2>See, change or delete your data</h2>
      <p>Sign in, then open the menu at the top of the page that shows your number, partly hidden.</p>
      <ul>
        <li><b>See your choices:</b> the two boxes show what you have agreed to.</li>
        <li><b>Withdraw consent:</b> untick a box. The change is saved at once.</li>
        <li>
          <b>Delete your data:</b> choose &ldquo;Delete my data&rdquo; and confirm. This removes your number, your consent
          record and your viewing history from our system. It cannot be undone.
        </li>
      </ul>
      <p>
        Deleting here does not remove what Google Analytics or Clarity already hold{COMPANY.crmProvider && `, or your record in ${COMPANY.crmProvider}`}. For that, for a copy of your data,
        or if you never signed in, write to the contact below.
      </p>

      <h2>Complaints and questions</h2>
      <p>
        Grievance officer: {COMPANY.grievanceOfficer}<br />
        Email: {COMPANY.grievanceEmail}<br />
        Address: {COMPANY.address}
      </p>
      <p>See also the <Link href="/terms">terms of use</Link>.</p>
    </DocPage>
  );
}
