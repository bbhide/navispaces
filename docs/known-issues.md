# Known issues

What is not finished or not switched on, as of 23 December 2026. Go-live needs the first three groups cleared.

## Needs an outside account or approval

| What | Today | What it affects |
|---|---|---|
| SMS provider (MSG91) and DLT approval of the sender and message | Not set up. The code is shown on screen, only to numbers on a test list. The MSG91 connection has **not been tested** against MSG91 | No member of the public can sign in |
| Cloudflare Turnstile (checks a person is asking) | Not set up. Real SMS will not be sent without it | Sign-in |
| WhatsApp Business number, provider and message template | Not set up. The connection has **not been tested** | No price or possession alerts are delivered. They wait, and are dropped after 7 days |
| WhatsApp sales number on the site (`WHATSAPP_SALES_NUMBER`) | Empty | "Chat on WhatsApp" records the request but opens no chat |
| Email provider for sales alerts | Not set up | Nobody is emailed about a call back request, and nothing is escalated. Staff must watch the desk |
| Cloudflare Access (staff sign-in) | Must be set up for each site | Until then `/desk` and `/admin` are closed to everyone |
| Managed Postgres with point-in-time restore | Not in place. The database runs inside the app | Up to a day of leads can be lost. The five-minute recovery target **cannot** be met |
| Object storage for pictures (R2) | Not set up, and **not tested**. Pictures are kept on the server | Pictures depend on the server and its backup |
| Storage and a key for off-server backups | Must be set up on the server | No backup runs until then |
| Outside uptime monitor, and a chat webhook for faults | Not set up | Nobody is told if the server is down |
| Error reporting tool | None outside the app. The app posts its own server and browser errors to a chat webhook (`lib/report.ts`) once `ALERT_WEBHOOK` is set. It is not set yet | Until then faults are only in the server's log. A rising error rate and SMS failures still have no alert of their own |

## Needs the client's facts

The agent registration number, the legal entity name, and the grievance officer's name and email are required by law: a
build with `SITE_LIVE=1` fails without them.

Those with a setting name are filled in `/etc/navispaces-deploy.env` and shown after a rebuild, with no change to the
code. `lib/site.ts` is the one place that reads them.

| What | Where it shows |
|---|---|
| MahaRERA agent registration number (`AGENT_RERA_NUMBER`) | Footer and About page say "to be added" |
| Legal entity name and registered address (`LEGAL_ENTITY_NAME`, `REGISTERED_ADDRESS`) | About, Privacy and Terms pages |
| Grievance officer's name and email (`GRIEVANCE_OFFICER`, `GRIEVANCE_EMAIL`) | Privacy and Terms pages |
| Commission or fees taken from developers (`COMMISSION_DISCLOSURE`) | About page |
| Names of the SMS and WhatsApp providers (`SMS_PROVIDER_NAME`, `WHATSAPP_PROVIDER_NAME`) | Privacy notice |
| WhatsApp sales number (`WHATSAPP_SALES_NUMBER`) | "Chat on WhatsApp" on project pages |
| Accountant's sign-off on stamp duty, registration and GST rates, and its date (`RATES_CONFIRMED_ON`) | Calculator, method page and guides say "still to be confirmed". With the date set, both calculators and the method page show it. The guides are text and must be edited |
| Authors of the guides | Both guides say "author to be confirmed". They are drafts, so they are not on the site. Their worked example is a sample project and needs a real one before they are published (`content/guides`) |
| Lawyer's review of the privacy notice, terms and consent wording (`LEGAL_APPROVED=1` once done) | The first two say "Draft, awaiting legal review" |
| Lawyer's view on a contact button on projects the team has no mandate for | Project pages |
| Written permission for developer images, plans, brochures and walkthroughs | Pictures stay hidden without it. The Kalpataru walkthrough is off the public site |
| Names and phone numbers for on call, data owner and lawyer | Runbook in `DEPLOYMENT.md` |
| A contact for reporting faults | `HANDOVER.md` |
| Staff names, work emails and roles | Staff list and Cloudflare Access |

## Needs real data

- **The RERA extract must come from RERA Inspector's production database.** The local copy used so far has almost no
  detail filings. It lacks project type and deregistration facts, so every imported project is held. The parts of the
  extract that read those filings have run only on invented rows.
- **RERA Inspector has no nightly export yet.** The extract script is not installed there, and nothing copies its
  output to this server. The import side is ready: `navispaces-import.timer` runs at 03:00 India once
  `RERA_EXTRACT_DIR` is set, and `RERA_EXTRACT_FETCH` is where the copy command goes. Neither has run on a server.
- A data licence between RERA Inspector's operator and the client.
- **Area outlines must be drawn or confirmed by staff.** No imported position is trusted without one, and no project
  is public until someone accepts its position.
- Asking prices, flats, cost charges and pictures must be entered by staff.
- Everything on the site today is invented sample data. It must be removed before go-live.
- **The register records in the local extract are too old to publish.** In the release rehearsal, 4,171 of its 4,206
  records had been read more than 45 days before. A Register page is hidden after 45 days, so almost all of them would
  be hidden until the extract is refreshed.

## Known limits

- **Sample data and the built-in database.** With `ALLOW_EMBEDDED_DB=1` and `ALLOW_SAMPLE=1`, which the demo needs, a
  site without `DATABASE_URL` fills an empty database with invented projects by itself, and there is no command to
  remove them there. Go live on Postgres, without either setting and without loading the sample.
- Someone with several network addresses can use up the sign-in codes one number may be sent (15 an hour, 30 a day),
  so its owner waits for a new one.
- `npm run db:sample -- --remove` removes the sample projects and leads from Postgres. In production it prints how many
  and deletes nothing until `--yes` is added. While the sample leads are there, their invented numbers cannot be used
  to sign in on a production server ("The code could not be sent"), so nobody real is deleted with them. Leads made by the load test, or
  by trying the site by hand, are not marked as samples, so it leaves them.
- The Content-Security-Policy is report-only until the build has `CSP_ENFORCE=1`. The enforced policy was tried locally
  on the pages, the maps and the 3D building with no violation. The Google and Microsoft Clarity addresses in it come
  from their own guides and were **not tried**: those scripts load only on the real address. A tag added later in
  Google Tag Manager may need another address.
- **Google tag, Clarity and Turnstile have not been tried under the enforced policy on the real domain.** Turnstile
  was tried on a local production build with `CSP_ENFORCE=1` and Cloudflare's public test keys, in Chromium only: the
  widget loaded with no violation, the keyboard could reach and answer it, and a code was sent. Repeat it with
  `E2E_TURNSTILE=1 npm run test:e2e -- --project=turnstile` (needs the internet). The real keys are untested.
- The releases layout, rollback, TLS, backups, Cloudflare script, staging and recovery steps have **not yet been run
  on a server**. Some commands in `deploy/cloudflare.sh` are unconfirmed.
- Traffic between Cloudflare and the server is plain http until the steps in `DEPLOYMENT.md` are done. That includes
  phone numbers.
- A release causes a few seconds of "502" errors.
- A change made by the import can take about a minute to show, and Cloudflare may keep a page for 10 minutes.
- A real project's page is hidden when it has not been checked for 45 days. For a Register page that means the date its
  record was read, so the import must keep running.
- No alerts are sent between 21:00 and 09:00 India time, and at most 2 a day to one buyer.
- No result of the load test on staging, the recovery rehearsal or the outside security review is recorded yet.
- The browser tests do not run against the live site. `scripts/check-release.sh --expect live` checks it with plain
  requests; the map, sign-in and the desk are checked by hand.
- "Delete my data" does not remove what Google Analytics and Microsoft Clarity already hold. Backups keep deleted data
  for up to 35 days.
- Google Ads conversion tags are not in the code. Check the Google tag's settings, including that it does not collect
  phone numbers or emails by itself.
- The map tiles come from a free service (OpenFreeMap) with no service promise.
- Distances are straight lines. Drive times have no traffic. 3D towers are indicative.
- The file `public/tours/kalpataru-grande-a.html`, a real developer's walkthrough, is readable in the public code
  repository. It must be moved or removed, and the owner must decide about the history.
- Admin spreadsheets take 500 rows and 1 MB at most. Pictures are JPEG, PNG or WebP up to 8 MB.
