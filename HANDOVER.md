# NaviSpaces handover

## What it is

A website for finding new homes in Navi Mumbai: projects on a map, all-in cost, comparison, and mobile number sign-in.
Staff use a **sales desk** (`/desk`) to work leads and an **admin panel** (`/admin`) to manage projects. Project
registration facts are imported from RERA Inspector. Prices and pictures are entered by staff.

## Run it on your own computer

You need Node 22.

    npm install
    npm run dev          # http://localhost:3000

It starts with invented projects. To open `/desk` and `/admin`, see "Run it" in [README.md](README.md).

## Where the documents are

| For | Read |
|---|---|
| Testing the site, for anyone | [docs/test-script.md](docs/test-script.md) |
| What is not finished | [docs/known-issues.md](docs/known-issues.md) |
| Commands and how the code is arranged | [README.md](README.md) |
| Servers, settings, releases, backups, recovery, runbook | [DEPLOYMENT.md](DEPLOYMENT.md) |
| RERA Inspector extract format | [integrations/rera-inspector/README.md](integrations/rera-inspector/README.md) |

## How releases work

Commit and push to `main`, wait for the checks on GitHub to pass, then run `deploy/update.sh` on the server. Nothing
is edited on the server. To undo, run `deploy/rollback.sh`. Details: [DEPLOYMENT.md](DEPLOYMENT.md), "Release a change".

## Report a fault

Send it to **[fault contact to be confirmed: name, email, phone]**. Say what you did, what you saw, the page address,
the time, and your phone or computer and browser. Add a screenshot. Never put a buyer's phone number in the report.

## Go-live, in this order

Do not start until the "outside account", "client's facts" and "real data" items in
[docs/known-issues.md](docs/known-issues.md) are done.

1. **Server ready.** Managed Postgres in `DATABASE_URL`, https all the way (SSL mode Full (strict), http redirects,
   HSTS raised to one year after a week), backups on, a restore rehearsed in the last 30 days, alerts tested.
2. **Real sign-in.** Set `SMS_SENDER=msg91`, the MSG91 and Turnstile settings. Remove `ALLOW_SCREEN_OTP` and
   `SCREEN_OTP_NUMBERS`. Check a code reaches a handset and nowhere else.
3. **Real data only.** No sample projects or sample leads. Every public project shows its MahaRERA number and QR code,
   its position is checked, and every picture has written permission.
4. **Legal text.** Agent registration number in `lib/site.ts`. Company name, address and grievance contact filled in.
   Privacy notice and terms approved.
5. **`SITE_LIVE=1`** in `/etc/navispaces-deploy.env`, then `REBUILD=1 /srv/navispaces/deploy/update.sh`. Set it on the
   live server only, never on staging.
6. **Banner.** It goes by itself with step 5. Check no page shows it.
7. **Robots.** Also by itself with step 5. Check `/robots.txt` no longer says `Disallow: /`, the `noindex` tag is gone,
   and `/llms.txt` and `/sitemap-index.xml` open.
8. **Enforce the Content-Security-Policy.** First use every page with the browser's console open and fix any
   warning from the policy (no reports are collected). Then change
   `Content-Security-Policy-Report-Only` to `Content-Security-Policy` in `next.config.ts` and release.
9. **Submit the sitemap** (`https://navispaces.com/sitemap-index.xml`) in Google Search Console and Bing Webmaster
   Tools, and set up the Business Profile.
10. **Check.** Run `scripts/check-release.sh` (see "Check a release" in `DEPLOYMENT.md`). Turn ads on only after a full
    week with no serious fault.
