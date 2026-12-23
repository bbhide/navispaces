# Known issues

What is not finished or not switched on, as of 23 December 2026. Go-live needs the first three groups cleared.

## Needs an outside account or approval

| What | Today | What it affects |
|---|---|---|
| SMS provider (MSG91) and DLT approval of the sender and message | Not set up. The code is shown on screen, only to numbers on a test list. The connection follows MSG91's documentation and is tested against a stand-in, **never against MSG91** | No member of the public can sign in |
| Cloudflare Turnstile (checks a person is asking) | Not set up. Real SMS will not be sent without it | Sign-in |
| WhatsApp Business number and message template, with Meta directly | Not set up. Tested against a stand-in, **never against Meta** | No price or possession alerts are delivered. They wait, and are dropped after 7 days |
| WhatsApp sales number on the site (`WHATSAPP_SALES_NUMBER`) | Empty | "Chat on WhatsApp" records the request but opens no chat |
| Email provider for sales alerts | Not set up. Tested against a stand-in for Resend, **never against a provider** | Nobody is emailed about a call back request, and nothing is escalated. Staff must watch the desk |
| TeleCRM, the customer's CRM | No workspace or token yet. Tested against a stand-in, **never against TeleCRM** | Leads stay on our own desk. The sync is off |
| Cloudflare Access (staff sign-in) | Must be set up for each site | Until then `/desk` and `/admin` are closed to everyone |
| Managed Postgres with point-in-time restore | Not in place. The database runs inside the app | Up to a day of leads can be lost. The five-minute recovery target **cannot** be met |
| Object storage for pictures (R2) | Not set up. Tested against MinIO, a real S3 store, **not against R2**. Pictures are kept on the server | Pictures depend on the server and its backup |
| Storage and a key for off-server backups | Must be set up on the server | No backup runs until then |
| Outside uptime monitor, and a chat webhook for faults | Not set up | Nobody is told if the server is down |
| Error reporting tool | None outside the app. The app posts its own server and browser errors to a chat webhook (`lib/report.ts`) once `ALERT_WEBHOOK` is set. It is not set yet | Until then faults are only in the server's log. A rising error rate and SMS failures still have no alert of their own |

### What is proven about the outside services, and what is not

The code was checked against each provider's public documentation in December 2026, then run over real connections
against local stand-ins (`tests/integration`). `DEPLOYMENT.md`, "Connect the outside services", has the command to try
each one when its keys arrive.

| Service | Proven here | Only a real account can show |
|---|---|---|
| MSG91 | The request has the documented form. An error inside an HTTP 200 is a failure. A refused code gives the buyer's allowance back. After a time-out the code stays good and no second SMS goes | That our template, sender id and DLT ids are accepted, that the SMS arrives and how fast. MSG91 does not publish an error body for this API: the ones tested follow its OTP page and its list of codes. A message it accepts and later drops shows only in its panel, so the app does not know |
| WhatsApp | The documented form, and Meta's error bodies. Nothing is sent twice after a time-out | That the template is approved and its variables fit, and delivery. Delivery reports are not read |
| Email | The form Resend documents, and its errors | The domain's verification, and that mail is not taken for spam |
| TeleCRM | The documented request, its 403, 400 and 429 in plain text, a 200 that says `Error`, and a missing identifier dropped in silence. Consent, the seven days, limits and what is logged | That the fields exist there with the right names and types: it drops the others and says nothing, so the first lead must be checked by eye. Real speed, and what a wrong enterprise ID, a 5xx or a dropped lead looks like: none is documented, and each stops the run |
| R2 | Upload, public read, type, cache header, delete, 6 MB, wrong key, wrong bucket and a store that is down, against MinIO | R2 itself, its custom domain, and its cache |
| Cache purge | The documented form. An HTTP 200 that says `"success":false` is logged as a failure | The token's rights, and that pages really clear |
| Turnstile | The check's documented form and errors, against a stand-in. The widget with Cloudflare's test keys, in a browser | The real keys on the real domain |
| Cloudflare Access | Good, expired, early, wrongly addressed and forged tokens, and a change of keys, with keys made for the test | A token from our own team, and the policy |
| IndexNow | The documented form and answers | That the engines accept our key, after go-live |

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
| Name of the CRM (`CRM_PROVIDER_NAME`), and a lawyer's yes to sending it numbers | Privacy notice. Nothing is sent to it before this is set |
| WhatsApp sales number (`WHATSAPP_SALES_NUMBER`) | "Chat on WhatsApp" on project pages |
| Accountant's sign-off on stamp duty, registration and GST rates, and its date (`RATES_CONFIRMED_ON`) | Calculator, method page and guides say "still to be confirmed". With the date set, both calculators and the method page show it. The guides are text and must be edited |
| Authors of the guides | Both guides say "author to be confirmed". They are drafts, so they are not on the site. Their worked example is a sample project and needs a real one before they are published (`content/guides`) |
| Lawyer's review of the privacy notice, terms and consent wording (`LEGAL_APPROVED=1` once done) | The first two say "Draft, awaiting legal review" |
| Lawyer's view on a contact button on projects the team has no mandate for | Project pages |
| Written permission for developer images, plans, brochures and walkthroughs | Pictures stay hidden without it. The Kalpataru walkthrough is on the demo site by its link only (owner's decision, 23 December 2026) and is left out of a live build |
| Names and phone numbers for on call, data owner and lawyer | Runbook in `DEPLOYMENT.md` |
| A contact for reporting faults | `HANDOVER.md` |
| Staff names, work emails and roles | Staff list and Cloudflare Access |

## Needs real data

- **The RERA extract must come from RERA Inspector's production database.** The local copy has been stripped of the
  detail filings, which alone say a project's type and whether its registration was cancelled or put on hold. A backup
  of 16 June 2026 has them for 846 of our 4,206 registrations (`integrations/rera-inspector/export-from-backup.sh`).
  With it, 26 of 4,070 projects lack only a trusted position. The projects of the other 3,360 registrations stay held:
  an unknown cancellation is never treated as a clean record.
- Even with every filing, older ones often have no unit list, so the number of flats is unknown and the project is held.
- **RERA Inspector has no nightly export yet.** The extract script is not installed there, and nothing copies its
  output to this server. The import side is ready: `navispaces-import.timer` runs at 03:00 India once
  `RERA_EXTRACT_DIR` is set, and `RERA_EXTRACT_FETCH` is where the copy command goes. Neither has run on a server.
- A data licence between RERA Inspector's operator and the client.
- **Area outlines must be corrected and confirmed by staff.** OpenStreetMap has no outline for any of the 21 areas
  (asked again on 23 December 2026). Each now has a rough draft, drawn from area centres by
  `scripts/draft-outlines.mjs`. It follows no road or sector and counts for nothing until someone checks every edge
  and saves it. In a trial with all 21 confirmed unchanged, 1,709 of 4,070 positions were trusted. Of the 732 of those
  filed under a village named like one of the areas (Panvel left out), 567 (77%) fell in that area, so the edges do need work.
- No imported position is trusted without a confirmed outline, and no project is public until someone accepts its
  position. 1,532 projects have only a pincode and 52 have no position at all: staff must place those by hand.
- Asking prices, flats, cost charges and pictures must be entered by staff.
- Everything on the site today is invented sample data. It must be removed before go-live.
- **The register records in the local extract are too old to publish.** The local copy's crawl stopped in August 2026
  (4,132 of its 4,206 records were read in June, the last on 20 August; 35 have no date), and the backup is from June. A Register page is hidden after 45 days, so almost all of them would
  be hidden until the extract is refreshed.

## Known limits

- **Sample data and the built-in database.** With `ALLOW_EMBEDDED_DB=1` and `ALLOW_SAMPLE=1`, which the demo needs, a
  site without `DATABASE_URL` fills an empty database with invented projects by itself, and there is no command to
  remove them there. Go live on Postgres, without either setting and without loading the sample.
- **Moving the leads to Postgres.** `npm run db:copy` moves what the built-in database holds, without the sample, into a
  new Postgres (`DEPLOYMENT.md`, "Copy the data to Postgres"). It was tested here on Postgres 16, **not on the server or
  with a managed provider**. The site is down while it runs and rebuilds. It works once, one way, into empty tables. It
  must come before any import there. Areas already in Postgres are kept, so changes staff made to those are done again in
  `/admin`; the command says when there are any. It reads each table whole into memory.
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
- **Interest by project** starts with visits made after this release: earlier visits have no reading time or tools, and the
  desk says "Not recorded". Reading time is what one browser reports, at most 30 minutes a day for each project. The levels
  and points are first guesses, to be tuned against real bookings. Looking at a list or a picture without pressing it is not
  seen, and nor is a QR code scanned with another phone. There is no share button to record. Demo walkthroughs count as a
  tool in the score but are not in the table, because they do not belong to a project in the catalogue.
- Reading time is sent every 30 seconds, and each piece counts towards the limit of 5,000 events a day from one network
  address. If many buyers share one address (an office, a mobile network), some of their activity can go unrecorded.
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
- After a time-out at MSG91 the page says the code could not be sent, though it may still arrive. The
  server would accept it, but the page does not open the box to type it in. The buyer can ask again after 30 seconds. After a time-out at WhatsApp the alert is recorded as sent and is
  not repeated. A time-out at the email provider can mean two emails to staff.
- WhatsApp alerts: a refusal that is not about one buyer (an expired token, a paused template, a rate limit, a code we do
  not know) stops the run, and the timer's job fails with the reason. Nothing is lost, but nothing else goes either until
  it is put right or the alert is 7 days old. One alert that Meta refuses for its own wording holds the rest the same way.
- TeleCRM gets facts from us and sends nothing back, so notes and statuses there and on our desk are separate. After a
  time-out the same facts go again; that is harmless, but may count as a repeat under the token's "Lead Recapture"
  setting. A timeline entry is not repeated, so one can be lost.
- TeleCRM is told "do not contact" only when a buyer withdraws consent or deletes their data (the owner's decision,
  23 December 2026). When our seven days end nothing more is sent and the lead stays as it was in TeleCRM; its consent
  field says "Can be contacted until" with the date. Our own desk still refuses contact after that date, so the two
  can disagree: the team, and any automation in TeleCRM, must read that date themselves. The consent wording buyers
  agree to on the site still promises seven days and has not been changed.
- When a buyer deletes their data, TeleCRM is told once not to contact them. Its documentation offers this API no way to
  delete a lead, so someone must delete it there. If that one message fails, the app's log names the lead by id.
- **With R2, a picture's address stays readable by anyone who has it** until the picture is deleted. That includes one
  uploaded without a permission, or whose permission was withdrawn: the site stops showing it, but the file stays.
  Delete the picture to remove it. If R2 is down at that moment, staff are told it was not deleted and it stays listed, so they can try again. A
  browser that has seen a picture may keep it for a year. On the server's own folder none of this applies.
- Admin spreadsheets take 500 rows and 1 MB at most. Pictures are JPEG, PNG or WebP up to 8 MB.
