# Deployment

Live site: https://navispaces.com

https://www.navispaces.com and the address it was first tested on, https://navispaces.reraready.site, forward to it
page for page. That is set in `deploy/nginx.conf`.

This repo is public, so the server address and every secret are left out on purpose. Commands below use `SERVER` for
the server's IP address, which is on the instance page in the Lightsail console.

**Not yet run on a server:** the releases layout, the first release, rollback, TLS and backups have run only in the
container under "Rehearse on a laptop". The Cloudflare script, staging and the recovery procedure have not run at all.
Try each on staging first and fix this file.

## How it fits together

    Visitor --https--> Cloudflare --> nginx --> Next.js on 127.0.0.1:3000 --> database

| Part | Where | Notes |
|---|---|---|
| DNS, HTTPS, cache | Cloudflare, domain `navispaces.com` | A records for the bare domain and `www`, proxied |
| Server | AWS Lightsail, Ubuntu 24.04, 2 GB memory plus 2 GB swap | |
| Web server | nginx, `/etc/nginx/sites-available/navispaces` | Built by `update.sh` from `deploy/nginx*.conf`. Also limits request rates |
| Code | `/srv/navispaces`, a clone of this repo | The scripts run from here |
| Releases | `/srv/navispaces/releases/<commit>`, `current` links to the live one | The last five are kept |
| App | systemd service `navispaces` | `deploy/navispaces.service`. Starts on boot, restarts on failure |
| Scheduled jobs | `navispaces-*.timer`: `backup`, `retention`, `import`, `escalate`, `alerts`, `crm`, `monitor` | See "Scheduled jobs" |
| Settings | `/etc/navispaces.env` and two more, below | Readable by root only, never committed |
| Database | `/var/lib/navispaces` (PGlite), or Postgres when `DATABASE_URL` is set | |

The map uses OpenStreetMap data served by OpenFreeMap. It needs no API key and no Google Maps account.

## Release a change

Every change goes laptop, GitHub, server, in that order. Nothing is copied to the server or edited on it.

1. Commit and push to `main` from the laptop:

   ```bash
   git add -A && git commit -m "What changed" && git push
   ```

   There is no CI: nothing on GitHub checks a commit. Before pushing, run `npm run lint`, `npm run typecheck`, `npm test`
   and `npm run test:e2e` on the laptop, and `npm run test:pg` with a test Postgres when a query changed.

2. On the server:

   ```bash
   ssh ubuntu@SERVER /srv/navispaces/deploy/update.sh
   ```

3. From the laptop, run the checks in "Check a release".

What `update.sh` does, in order:

1. Stops if files were edited on the server, then pulls `main`. It also stops if nginx does not have Cloudflare's
   address list (`/etc/nginx/conf.d/cloudflare-realip.conf`, see "Set up a new server", step 4), because all visitors
   would then share one set of limits. Check the file is on the server before the first release with this rule.
2. Builds in `releases/<commit>`, with the live release's packages when `package-lock.json` is the same. The running site is not touched. A failed build leaves nothing behind.
3. With `DATABASE_URL` set, runs `npm run db:migrate` and then `npm run db:reference` before the build and the
   switch. The second loads what is real whatever projects there are: stations, schools, hospitals and areas. It
   writes only what differs, and removing the sample leaves it.
4. Points `current` at the new release, restarts, and asks `/api/health` for the new commit. If that fails, it puts
   the previous release back by itself, waits until that one answers, and deletes the failed one.
5. Clears the Cloudflare cache, installs nginx config and timers if they changed, and removes old releases.

The restart takes a second or two, during which nginx answers 502. A release that builds but does not pass the health
check costs more: the site was down for 31 and 51 seconds in two rehearsals while it was tried and the old one put
back.

After changing `/etc/navispaces.env`, run `sudo systemctl restart navispaces`. After changing a `NEXT_PUBLIC_*`
value, `DATABASE_URL`, or anything marked "Build" below, run `REBUILD=1 /srv/navispaces/deploy/update.sh`, because they are used at build
time.

**Migrations are forward only and are not undone by a rollback.** A migration must leave the previous release
working: add first, remove in a later release.

### The first release with this layout

The server as it is today builds and runs inside `/srv/navispaces`. The next ordinary `update.sh` moves it, with no
extra step: the old script pulls and hands over to the new one, which

1. keeps the running build, with its own code, as a release (`releases/<old commit>`), so that it can be gone back to;
2. builds the new release while the old one keeps serving;
3. switches, and installs the new service file, nginx config and timers;
4. removes the old `.next` and `node_modules` from the clone.

If the new release does not pass its checks, the old code is put back by itself.

### Before the first release of this branch

Rehearsed in a container on 23 December 2026, not on the server. The release changes what the app needs, so do these
**before** it, in this order:

1. Take a backup by hand. The database is changed as the new code first opens it, and no rollback undoes that:

   ```bash
   sudo systemctl stop navispaces; sudo tar -czf ~/navispaces-$(date +%F).tar.gz -C /var/lib navispaces; sudo systemctl start navispaces
   ```

   Copy it off the server, from the laptop. It contains phone numbers, so store it somewhere private:

   ```bash
   scp "ubuntu@SERVER:navispaces-*.tar.gz" .
   ```

2. Check the server:

   ```bash
   git -C /srv/navispaces status --short                              # prints nothing
   node --version                                                     # v22 or newer
   grep -c set_real_ip_from /etc/nginx/conf.d/cloudflare-realip.conf   # about 20
   df -h /srv                                                         # at least 4 GB available. Each release takes about 1 GB
   ```

   If the third says the file is missing, make it: "Set up a new server", step 4.

3. Add to `/etc/navispaces.env` (`sudo nano /etc/navispaces.env`): `OTP_KEY` (`openssl rand -hex 32`), `JOB_KEY`
   (`openssl rand -hex 16`), and either the `MSG91_*` and Turnstile settings with `SMS_SENDER=msg91`, or, only while the
   site is a demo, `ALLOW_SCREEN_OTP=1` with `SCREEN_OTP_NUMBERS`. Without one of these, nobody can sign in. See
   "Sign-in while the site is a demo". **Leave `DESK_KEY` there**: the new code ignores it, but the old code needs it if
   you go back. Remove it a few releases later.
4. While the site is a demo on the built-in database, add `ALLOW_EMBEDDED_DB=1` and `ALLOW_SAMPLE=1` to the same file.
   Without the first, or without `OTP_KEY`, `update.sh` stops before building and names what is missing. Without the
   second there are no projects, so `update.sh` puts the old release back and names the setting. Remove both
   lines on the day `DATABASE_URL` is set: with them gone, a lost `DATABASE_URL` stops the site instead of moving it,
   unnoticed, to an empty local database. **Do not set `DATABASE_URL` for this release:** the leads are in the built-in
   database, and nothing copies them to Postgres.
5. Set up Cloudflare Access (below) and add `CF_ACCESS_TEAM` and `CF_ACCESS_AUD`. Until then `/desk` and `/admin` are
   closed to everyone: the old desk key no longer opens them.
6. Bring this branch into `main`, push, wait for GitHub Actions to go green, and release as always:

   ```bash
   ssh ubuntu@SERVER /srv/navispaces/deploy/update.sh
   ```

   Among the output, in this order:

   ```
   the running build is kept as release <old commit>
   nginx config updated
   deployed <new commit and its message>
   ```

   Warnings that the Cloudflare cache was not cleared, and that backups, the import or
   `ALERT_WEBHOOK` are not set up are expected until those are. A line starting `Stopped:` means the old site is still
   the one being served, unless it says otherwise. Correct what it names and run the same command again.
7. Check, on the server:

   ```bash
   curl -s http://127.0.0.1:3000/api/health             # "ok":true, the new commit, "database":"pglite"
   /srv/navispaces/deploy/rollback.sh --list             # two releases, the new one marked (live)
   systemctl list-timers 'navispaces-*' --no-pager       # retention, monitor, escalate, alerts, crm; backup and import once set up
   ```

   Then "Check a release", with `--expect blocked`.
8. Add the first admin ("Staff"), and set up nightly backups ("Backups").

What to expect: leads, visits, events and the consent record all carry over. Everyone is signed out once, because
sign-ins are now stored in another form. The site keeps serving during the build and does not answer for a second or so
at the switch. When the first release was made to fail, the site was down for about a second with `ALLOW_SAMPLE`
missing, and for 31 seconds with an app that would not start. The old code was then back with its data.

**To go back to the old code** after this release: `/srv/navispaces/deploy/rollback.sh`. It keeps everything that came in
meanwhile, and prepares the database so that sign-in works on the old code. People sign in once more, and the scheduled
jobs fail until a newer release is live. `update.sh` goes forward again.

### Sign-in while the site is a demo

A code is tied to the browser that asked for it, by a cookie that lasts 30 minutes (`__Host-otp`), and the codes are
in `otp_codes` (migration `0070`). Knowing a number is not enough to replace its code, and wrong codes lock only the
browser that typed them. The old `otps` table is left so that a rollback still works.

How often a code can be asked for (`lib/limits.ts`): one number from one network address, once in 30 seconds, 5 an hour
and 10 a day; one number from everywhere together, 15 an hour and 30 a day; one address, for any numbers, 30 an hour
and 40 a day; the whole site, `SMS_DAILY_CAP`. So one stranger cannot use up a number's codes from elsewhere. **What is
still possible:** someone with several addresses can use up a number's 15 or 30, and someone on the owner's own network
address (mobile networks share them) can use up its 5 or 10. Its owner then waits up to an hour, or a day, for a new
code. Raising the overall limits would let the same person send that phone more messages, at our cost.

Until real SMS works, the code is shown on the page. Whoever asks for a code can then sign in as that number, so it
works only for the numbers you list. In `/etc/navispaces.env`:

```
ALLOW_SCREEN_OTP=1
SCREEN_OTP_NUMBERS=<number>,<number>
```

List only the team's own numbers, never a customer's: anyone who guesses a listed number can sign in as it. Every
other number is told "Sign-in by SMS is not switched on yet." and gets no code. On the day MSG91 goes live, remove
both lines, set `SMS_SENDER=msg91`, and restart.

### Undo a release

On the server, in seconds, with no build:

```bash
/srv/navispaces/deploy/rollback.sh            # the release that was live before
/srv/navispaces/deploy/rollback.sh --list     # what is kept
/srv/navispaces/deploy/rollback.sh <commit>   # a particular one
```

Then revert on the laptop and push, or the next `update.sh` brings the bad commit back:

```bash
git revert --no-edit HEAD && git push
```

### Rehearse on a laptop

`deploy/rehearsal/rehearse.sh` runs the set-up, release, rollback, backup and go-live steps of this file for real in a
throwaway Ubuntu container with systemd and nginx, and prints what passed. Run it after changing this file, `deploy/` or
`scripts/*.sh`. `deploy/rehearsal/upgrade.sh` does the same for the first release onto a server that runs the old code
(`OLD=<commit>` names that code once `main` has moved on). It takes the last commit of the branch you are on, with your
working copy of `deploy/` and `scripts/*.sh`. It needs Docker with 6 GB of free disk, the image `minio/minio`, and a
Postgres 16 container (the comment at its top says how to name it). It contacts neither the server nor GitHub, and
cannot show how the real server, Cloudflare or real certificates behave.

## Check a release

```bash
read -rs JOB_KEY && export JOB_KEY      # paste JOB_KEY from the server's settings
scripts/check-release.sh https://navispaces.com "$(git rev-parse HEAD)"
```

The commit, the kind of database, the sample data and the backup are shown only to a caller with `JOB_KEY`. Without the
key, leave the commit out: the script then says what it skipped. With `--expect live` a missing or wrong key is a
failure, because sample data on a live site would go unseen.

It checks status codes, the http redirect, headers, `robots.txt`, a project page's structured data, `/api/health`, and
that lead data and the staff pages are closed. Add `--expect blocked` before launch or `--expect live` after it to check
that the site is closed or open as it should be: with `live` it also asks for a project page and `/llms.txt` as each
assistant's crawler, and looks for placeholders and prototype wording. It only reads. Then by hand:

1. Open the site and confirm the map shows price pins.
2. Open a project page and confirm its small map loads.
3. Sign in, request a call back, and confirm the lead appears on `/desk`. Then use "Delete my data" in the account menu.

Check the production build, not only `npm run dev`. The two load stylesheets in a different order, which once hid
the map on the live site while it worked in development.

`/api/health` makes a real query and answers 200 with `{"ok":true}`, or 503 when the query fails. A request made on
the server itself, or one carrying `JOB_KEY` in the `x-job-key` header, also gets the release commit, the database kind
(`postgres` or `pglite`), whether invented projects or enquiries are in it (`sampleData`), how many projects visitors can
see (`publicProjects`), and the age of the last backup. A late backup is reported (`"stale":true`) but does not change the status.

## Environment variables

"Run" means the app or script reads it when it runs: restart after a change. "Build" means it is compiled in: set it
where `update.sh` reads it and run `REBUILD=1 update.sh`.

`/etc/navispaces.env`, read by the app and its jobs. Mode 600, owner root.

| Name | What it is for | When | Unset |
|---|---|---|---|
| `DATABASE_URL` | Postgres address | Build and run | Production refuses to start, unless `ALLOW_EMBEDDED_DB=1` |
| `ALLOW_EMBEDDED_DB` | `1` lets production run on the built-in database (PGlite) in `DATA_DIR`. Demo only | Run | Production needs `DATABASE_URL` |
| `ALLOW_SAMPLE` | `1` lets production fill an empty built-in database with the invented projects. Demo only | Run | It stays empty. No effect with `DATABASE_URL` |
| `DATA_DIR` | PGlite folder (and `media/` under it). The service file sets `/var/lib/navispaces` | Run | `.data/` |
| `MEDIA_DIR` | Folder for uploaded pictures when R2 is not set up. The app serves them at `/media/...` once permission is on file and the project is published | Run | `media/` in `DATA_DIR`, else `.data/media` |
| `OTP_KEY` | Key for hashing sign-in codes | Run | Production refuses to start |
| `SMS_SENDER` | `msg91` for real SMS, `screen` to show the code on the page | Run | `screen` |
| `ALLOW_SCREEN_OTP` | `1` allows `screen` in production, for the numbers in `SCREEN_OTP_NUMBERS`. Demo only | Run | Nobody can sign in on `screen` in production |
| `SCREEN_OTP_NUMBERS` | The numbers `screen` serves in production, separated by commas. The team's own numbers only: anyone can sign in as them | Run | No number is served |
| `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID` | The SMS provider's key, and MSG91's own id for the template (not the DLT id). See "Connect the outside services" | Run | `msg91` fails: no codes are sent |
| `SMS_DAILY_CAP` | Ceiling on sign-in codes in 24 hours | Run | 500 |
| `TURNSTILE_SECRET` | Cloudflare Turnstile check before a code is sent. Set with `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, or neither | Run | No check on `screen`. With `msg91` in production, no codes are sent |
| `CF_ACCESS_TEAM` | Cloudflare Access team name (the part before `.cloudflareaccess.com`) | Run | Without both, staff sign in with an email and a password. With only one, staff pages are closed to everyone |
| `CF_ACCESS_AUD` | Audience tag of the Access application | Run | As above |
| `STAFF_DEV_EMAIL` | Local development only: signs this staff member in | Run | No effect. Ignored in production |
| `NOTIFY_SENDER` | How sales are told of callbacks: `email`, or `log` (development) | Run | `email` in production, `log` otherwise |
| `EMAIL_API_URL`, `EMAIL_API_KEY`, `EMAIL_FROM` | The email provider for those messages, such as Resend. See "Connect the outside services" | Run | Nothing is sent; retried by the escalation job |
| `WHATSAPP_SENDER` | `template` for real messages, `log` (development) | Run | `template` in production, `log` otherwise |
| `WHATSAPP_API_URL`, `WHATSAPP_API_TOKEN`, `WHATSAPP_ALERT_TEMPLATE` | Meta's Cloud API address, its token and the approved template for alerts. See "Connect the outside services" | Run | Alerts stay queued and are dropped after 7 days |
| `WHATSAPP_TEMPLATE_LANG` | Language code of that template | Run | `en` |
| `ALERTS_DAILY_CEILING` | Most alerts sent a day, to everyone | Run | 500. A value that is not a number stops sending |
| `CRM_SENDER` | `telecrm` sends leads to the customer's TeleCRM, `log` writes field names to the console (development only). See "TeleCRM" under "Connect the outside services" | Run | The sync is off: nothing is queued or sent |
| `TELECRM_ENTERPRISE_ID`, `TELECRM_TOKEN` | The workspace's id and an **Async** API token | Run | Leads stay queued and the timer's job fails with the reason |
| `TELECRM_FIELDS` | JSON: which fact goes into which TeleCRM field, and as what type | Run | The names in the table under "TeleCRM" |
| `TELECRM_ACTION_CODE`, `TELECRM_ACTION_NOTE_FIELD` | The number of a TeleCRM custom action for call backs and cost sheets, and the API name of its text field | Run | No timeline entries; `note` |
| `JOB_KEY` | Lets the escalation, alert and CRM timers call the app, and shows the detail of `/api/health` | Run | Those routes answer 503 and the timers stay off |
| `APP_URL` | Where the job scripts call the app | Run | `http://127.0.0.1:3000` |
| `CF_ZONE_ID`, `CF_PURGE_TOKEN` | The zone, and a token that may purge its cache. Changed pages are cleared from Cloudflare after a save, 30 addresses a call; above 600 the whole cache is cleared. Both or neither | Run | Old pages are served until they expire |
| `R2_ACCOUNT_ID` | Cloudflare account that holds the picture bucket; part of the upload address | Run | See below |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | R2 token that signs uploads and deletes | Run | See below |
| `R2_BUCKET` | Bucket the pictures are written to | Run | See below |
| `R2_ENDPOINT` | Only for a bucket kept in one jurisdiction, such as `https://ACCOUNT_ID.eu.r2.cloudflarestorage.com`, or another S3 store. Used in place of the address made from `R2_ACCOUNT_ID` | Run | The usual R2 address |
| `R2_PUBLIC_URL` | Public address the bucket is served from; picture links start with it. Its origin is also allowed in the Content-Security-Policy, which is fixed at build time; `update.sh` passes it to the build, so run `REBUILD=1 update.sh` after changing it | Run and build | Unless this, the bucket, both key settings and `R2_ACCOUNT_ID` (or `R2_ENDPOINT`) are all set, pictures are kept on the server |
| `INDEXNOW_KEY` | Tells Bing and others which pages changed. 8 to 128 letters, digits or `-` | Run | Off. Also off before launch |
| `RERA_EXTRACT_DIR` | Folder of the RERA Inspector extract: what `npm run import:rera` reads when none is given, and what "Run import" in `/admin` reads | Run | The script needs a folder; the admin buttons are not offered; the nightly import stays off |
| `RERA_EXTRACT_FETCH` | A shell command that puts tonight's extract in `RERA_EXTRACT_DIR`, such as a copy from object storage. Run as the `navispaces` user before each nightly import; if it fails, nothing is imported. It sees only `PATH`, `HOME`, `RERA_EXTRACT_DIR` and settings whose names start with `RERA_FETCH_`, so put a key it needs in one of those | Run | The nightly import reads whatever is in the folder |
| `ALERT_WEBHOOK` | Where `monitor.sh` posts faults, and where the app posts its own server and browser errors, as `{"text": "..."}`. A secret | Run | Faults are only logged |
| `RELEASE_COMMIT` | Overrides the commit `/api/health` reports | Run | Read from the release's `RELEASE` file |
| `BACKUP_STATUS_FILE` | Where the last backup time is written and read | Run | `/var/lib/navispaces-status/last-backup` |
| `HEALTH_URL` | What `monitor.sh` checks | Run | `http://127.0.0.1:3000/api/health` |

`NODE_ENV`, `NEXT_PHASE` and `VITEST` are set by the service file, Next.js and the test runner; do not set them.
systemd sets `STATE_DIRECTORY` for the monitor.

For development only, never on a server: `TEST_DATABASE_URL` (Postgres for `npm run test:pg`; the tests set `TEST_DB`
and `TEST_DB_TEMPLATE` from it) and `NEXT_DIST_DIR` (another build folder, so two builds do not collide).

`/etc/navispaces-deploy.env`, read by `update.sh` and `rollback.sh`. All optional. Mode 600, root.

| Name | What it is for | When | Unset |
|---|---|---|---|
| `SITE_URL` | Public address: links, sitemap, the same-site check on writes. Analytics load only for `https://navispaces.com` | Build | `https://navispaces.com` (`http://localhost:3000` outside `update.sh`) |
| `SITE_LIVE` | `1` opens the site to search engines and removes the prototype banner | Build | Closed |
| `CSP_ENFORCE` | `1` sends the Content-Security-Policy as a rule browsers obey | Build | Report-only: browsers log what it would block, and block nothing |
| `DEMO_WALKTHROUGHS` | The walkthrough made from a developer's plans, reachable by its link only. A demo build (no `SITE_LIVE`) has it unless this is `0`; a live build has it only with `1`, and only once permission is in writing | Build | There on a demo; on a live build those pages and `/tours/` answer 404 |
| `NEXT_PUBLIC_*` | Public values compiled into pages. `NEXT_PUBLIC_TURNSTILE_SITE_KEY` shows the Turnstile widget. May also be in `navispaces.env` | Build | No widget |
| `DOMAIN` | Host name put into the nginx config | Deploy | `navispaces.com` |
| `HTTPS_ONLY` | `1` makes port 80 redirect only. Set only after SSL mode is Full (strict) | Deploy | Port 80 serves the site |
| `CLOUDFLARE_API_TOKEN`, `CF_ZONE` | Clears the cache after a release. A token with Cache Purge only. Needs the `cf` CLI | Deploy | Warns; purge by hand |

The client's facts, in the same file. `lib/site.ts` is the one place that reads them, and a page shows a placeholder for
each one missing. With `SITE_LIVE=1`, four of them are required by law: `AGENT_RERA_NUMBER`, `LEGAL_ENTITY_NAME`,
`GRIEVANCE_OFFICER` and `GRIEVANCE_EMAIL`. Without them `update.sh` stops before it builds, `npm run build` fails, and both
name what is missing. `update.sh` only warns about the others. Write a value with spaces as it is, on one line; quotes around
it are optional.

| Name | What it is for | When | Unset |
|---|---|---|---|
| `AGENT_RERA_NUMBER` | The MahaRERA agent registration number, in the footer, the About page and the structured data | Build | "to be added" |
| `LEGAL_ENTITY_NAME` | The company that runs the site: About, Privacy, Terms | Build | "to be confirmed" |
| `REGISTERED_ADDRESS` | Its registered address: the same pages | Build | "to be confirmed" |
| `GRIEVANCE_OFFICER` | Name of the grievance officer: Privacy, Terms | Build | "to be confirmed" |
| `GRIEVANCE_EMAIL` | Their email: Privacy, Terms | Build | "to be confirmed" |
| `COMMISSION_DISCLOSURE` | What the company earns from developers, as a full sentence: About | Build | "to be confirmed" |
| `SMS_PROVIDER_NAME` | Who delivers sign-in codes: Privacy | Build | "to be confirmed" |
| `WHATSAPP_PROVIDER_NAME` | Who delivers alerts: Privacy | Build | "to be confirmed" |
| `CRM_PROVIDER_NAME` | The CRM that receives buyers' numbers: Privacy. **Needed before `CRM_SENDER=telecrm` sends anything in production** | Build | The notice does not mention a CRM, and nothing is sent to one |
| `WHATSAPP_SALES_NUMBER` | The sales number "Chat on WhatsApp" opens, with the country code. It is public | Build | The request is recorded and no chat opens |
| `LEGAL_APPROVED` | `1` once a lawyer has approved the privacy notice and the terms | Build | Both say "Draft, awaiting legal review" |
| `RATES_CONFIRMED_ON` | The day an accountant signed off the rates in `lib/cost.ts`, as YYYY-MM-DD. Any other form stops the build | Build | "still to be confirmed" |

Set for one command only: `REBUILD=1`, `ALLOW_NO_REALIP=1` (`update.sh`); `CF_HOST`, `DRY_RUN=1` (`cloudflare.sh`);
`CF_ACCESS_CLIENT_ID`, `CF_ACCESS_CLIENT_SECRET`, `JOB_KEY` (`check-release.sh`); `NAVISPACES_ROOT`, `HEALTH_TRIES` (trying the
scripts against a throwaway folder).

`/etc/navispaces-backup.env` is described under "Backups". `backup.sh` also reads `BACKUP_S3_PREFIX` (default
`navispaces`), `BACKUP_KEEP_DAYS` (35) and `AWS_REQUEST_CHECKSUM_CALCULATION` (`when_required`).

## Scheduled jobs

`update.sh` installs them.

| Timer | Runs | What | On when |
|---|---|---|---|
| `navispaces-backup` | 02:00 India | Encrypted backup off the server | `/etc/navispaces-backup.env` exists |
| `navispaces-retention` | 02:30 India | `scripts/retention.sh`: deletes what the privacy notice says we do not keep, including old sign-in codes and counts by hashed network address. With PGlite it stops the app for a few seconds | Always |
| `navispaces-import` | 03:00 India | `scripts/import.sh`: runs `RERA_EXTRACT_FETCH` if set, then imports `RERA_EXTRACT_DIR`. With PGlite the app is stopped meanwhile | `RERA_EXTRACT_DIR` is set |
| `navispaces-escalate` | Every 5 minutes | Chases unanswered callback requests | `JOB_KEY` is set |
| `navispaces-alerts` | Every 15 minutes | Price and possession alerts. Nothing is sent from 21:00 to 09:00 India | `JOB_KEY` is set |
| `navispaces-crm` | Every 2 minutes | Sends waiting leads to TeleCRM. Does nothing while `CRM_SENDER` is unset | `JOB_KEY` is set |
| `navispaces-monitor` | Every 5 minutes | `scripts/monitor.sh`, below | Always |

`sudo journalctl -u navispaces-NAME -n 50` shows a job's output.

## Cloudflare settings

`deploy/cloudflare.sh` holds these as `cf` commands. Run it from a signed-in machine. **It has not been run against
the account**, and some command names in it are unconfirmed: it says which. Try `DRY_RUN=1` first.

| Setting | Value | Command |
|---|---|---|
| DNS, `navispaces.com` and `www` | A records, server IP, proxied | dashboard |
| Always Use HTTPS | On | `cloudflare.sh https` |
| Authenticated Origin Pulls | On | `cloudflare.sh aop` |
| SSL/TLS mode | Full (strict), after the certificate is installed | `cloudflare.sh ssl-strict` |
| Cache rule | Catalogue pages for 10 minutes; `/api`, `/desk`, `/admin` never | `cloudflare.sh cache-rule` |
| Clear the cache | After each release | `cloudflare.sh purge` |

Add the cache rule only after `CLOUDFLARE_API_TOKEN` is on the server, so releases clear it. A page that starts to
differ by visitor must be taken out of the rule.

Always Use HTTPS was recorded as On but `http://navispaces.com` answered 200 on 22 December. After running the
command, confirm `curl -I http://navispaces.com` gives 301. If it does not, look for a Page Rule or Configuration Rule
that turns it off, and check the DNS record is proxied.

### Move to https all the way

Until this is done, traffic from Cloudflare to the server is plain http, including phone numbers. Keep this order;
another order gives errors or a redirect loop.

1. `cloudflare.sh https` and `cloudflare.sh aop`. Both are harmless with the server as it is.
2. In Cloudflare, SSL/TLS, Origin Server, create an origin certificate for `navispaces.com` and `*.navispaces.com`.
   Download the Authenticated Origin Pulls CA file from Cloudflare's documentation page for it. On the server:

   ```bash
   sudo install -d -m 755 /etc/ssl/navispaces
   sudo nano /etc/ssl/navispaces/origin.pem                     # the certificate
   sudo nano /etc/ssl/navispaces/origin.key                     # its private key
   sudo nano /etc/ssl/navispaces/cloudflare-origin-pull-ca.pem  # Cloudflare's CA
   sudo chmod 600 /etc/ssl/navispaces/origin.key
   ```

3. Open port 443 in the Lightsail firewall, then run `update.sh`. It adds the 443 server; port 80 keeps working.
4. `cloudflare.sh ssl-strict`, then run `check-release.sh`. If the site errors, set the mode back to Flexible in the
   dashboard and read `sudo tail /var/log/nginx/error.log`.
5. Add `HTTPS_ONLY=1` to `/etc/navispaces-deploy.env` and run `update.sh`. Port 80 now only redirects, and other host
   names get no answer on either port.
6. Limit the Lightsail firewall to Cloudflare. In the instance's Networking tab, restrict HTTPS (443) to the ranges
   at https://www.cloudflare.com/ips/, for IPv4 and IPv6, and delete the port 80 rule. Leave SSH.
7. `navispaces.reraready.site` is in another zone, which this certificate does not cover. Before closing port 80, add
   a redirect rule to `https://navispaces.com` in the `reraready.site` zone so the old address keeps working.
8. HSTS starts at one day (`deploy/nginx-tls.conf`). After a week without trouble, change `max-age` to `31536000`,
   commit and release.

The shared origin-pull certificate proves a request came through Cloudflare, not through our zone. The firewall and
the certificate together are what keep people from going around Cloudflare.

## Connect the outside services

None of these has an account yet. The code follows each provider's public documentation as read in December 2026 and
is tested against local stand-ins ([docs/known-issues.md](docs/known-issues.md) says what that does and does not
prove). When a service's keys arrive, put them in `/etc/navispaces.env`, then try it before restarting the app:

```bash
cd /srv/navispaces/current
try() { sudo node --env-file=/etc/navispaces.env --experimental-strip-types --no-warnings scripts/try-service.mjs "$@"; }
try sms 98XXXXXXXX            # says what it would do, and sends nothing
try sms 98XXXXXXXX --send     # sends one
```

Each run sends one message, lead or picture through the app's own code, to the target you give and to nobody else. It prints
the provider's raw answer with our keys hidden, then `Result: accepted.` or `Result: NOT accepted.` It writes nothing
to the database. Use your own phone, address or a page of the site. `purge` works on the live cache.

| Service | Command | A good answer |
|---|---|---|
| SMS | `try sms NUMBER --send` | HTTP 200, `"type":"success"`, and the SMS arrives with the code printed |
| WhatsApp | `try whatsapp NUMBER --send` | HTTP 200, `messages` with an `id` and `"message_status":"accepted"`, and the message arrives |
| Email | `try email ADDRESS --send` | HTTP 200 and an `id` from Resend, and the email arrives, not in spam |
| TeleCRM | `try telecrm NUMBER --send` | HTTP 200, `"status":"Created"` (or `Updated`) and an id in `modifiedLeadIds`. **Then check every field in TeleCRM** |
| Pictures (R2) | `try storage BUCKET --send` | PUT 200, GET 200 at the public address with type `image/png`, DELETE 204 |
| Cache purge | `try purge /about --send` | HTTP 200 and `"success":true` |

**"Accepted" is not "delivered".** For SMS and WhatsApp, look at the handset, and at the provider's delivery log.

### SMS: MSG91 and DLT

India's DLT rules need three things registered on an operator's DLT portal first: the company (its entity id), the
sender id (header), and the exact text of the message (its DLT template id). Then in MSG91:

1. Add the sender id with the DLT entity id.
2. SMS, Templates, Create template. Use the approved text word for word, the approved sender id, and the approved id in
   "DLT Template Id". Where DLT has `{#var#}`, write `##OTP##`: the name must be `OTP`, in capitals.
3. When it shows as approved, choose "Mark default" on that version. Copy **MSG91's own** template id to
   `MSG91_TEMPLATE_ID`. The DLT id is not used in the app.
4. Create an auth key for `MSG91_AUTH_KEY`. If its API security (IP list) is on, add the server's address.
5. Set `SMS_SENDER=msg91` and the Turnstile settings. In production no SMS goes without `TURNSTILE_SECRET`.

The app uses the Flow API (`/api/v5/flow`), not the OTP API, which takes the number and the code in the address. MSG91
answers most mistakes with HTTP 200 and `"type":"error"`; the app treats those as failures and logs the code, if there
is one:

| Code | Meaning |
|---|---|
| 207, 418, 208 | Auth key is wrong; server address is not on their list; address is blacklisted |
| 203, 211 | Sender id is wrong or the DLT entity id is missing; DLT template id is missing |
| 400, 401, 403 | Template id is wrong or archived; template is not approved yet; template is switched off |
| 301, 302, 303 | Not enough balance; account expired; account banned |
| 202, 407 | Number is not valid; international number blocked |
| 311 | The same message to the same number within 10 seconds |

MSG91 also says a message can be accepted and still fail. So read its SMS logs after the first test, and send a
**second** test: its real-time errors are reported from the second message on.

### WhatsApp: Meta's Cloud API

The app speaks to Meta's own API. MSG91's WhatsApp service and most other resellers use a different form and will not
work without a code change.

- `WHATSAPP_API_URL`: `https://graph.facebook.com/VERSION/PHONE_NUMBER_ID/messages`. Take both from the WhatsApp page of
  the app in Meta's developer dashboard. It is the phone number **id**, not the number.
- `WHATSAPP_API_TOKEN`: a system user's token with `whatsapp_business_messaging` and
  `whatsapp_business_management`, the system user having access to the WhatsApp account. Choose its expiry when making
  it and note the date: alerts stop when it ends. The temporary token on the "getting started" page lasts about a day.
- `WHATSAPP_ALERT_TEMPLATE` and `WHATSAPP_TEMPLATE_LANG`: the name and exact language code of the approved template
  (`en` and `en_US` are different). It has a body only, no header or button, with four **numbered** variables in this
  order: project name, what changed, the project page, the page where alerts are turned off. For example: "Update on
  {{1}}: {{2}}. See the project: {{3}} To stop these alerts, open {{4}} and turn them off."

Common codes in the log: 190 token expired, 132001 no approved template of that name and language, 132000 wrong number
of variables, 132015 template paused, 131042 payment problem, 131026 the number cannot receive it, 130429 too fast.

### TeleCRM

Sends each lead that sales may contact to the customer's TeleCRM workspace, through its Async API
(`POST https://next-api.telecrm.in/enterprise/ID/autoupdatelead`).

**What goes, and when.** About a minute after a buyer verifies their number, asks for a call back, downloads a cost
sheet or changes their consent, or their score or strongest interest changes, the timer sends the lead. Several events
make one send, and a lead with nothing new is not sent again. Only a buyer who agreed to contact and enquired in the
last seven days goes. When consent is withdrawn or the buyer deletes their data, one last update ticks "do not
contact"; nothing more goes until they may be contacted again. When the seven days end nothing more is sent and
TeleCRM is not told to stop: the lead's consent field there says until when it may be contacted. Sample leads never go. Nothing comes back
from TeleCRM: a status set there does not change our desk. We hold no name or email, so none is sent, and a name the
team types there is never overwritten.

**In TeleCRM, the customer:**

1. Creates these fields (Settings, Lead Fields) with **exactly** these API names, capitals included, and types. The API
   name is under the field's Properties. `phone` is there already.

| Our fact (key in `TELECRM_FIELDS`) | API name | Type in TeleCRM | Can also be sent as |
|---|---|---|---|
| `phone` | `phone` | Phone, and the workspace's **lead identifier** (the default) | |
| `score` | `lead_score` | Number | text |
| `reasons` | `score_reasons` | Text | |
| `topProject` | `top_project` | Text | |
| `interest`: High, Medium or Low | `interest_level` | Text or Dropdown | |
| `projects` | `projects_viewed` | Tags | text |
| `lastSeen` | `last_seen` | Date | text |
| `verified` | `first_verified` | Date | text |
| `callback` | `call_back_requested` | Checkbox | text (Yes, No) |
| `callbackProject` | `call_back_project` | Text | |
| `costSheet` | `cost_sheet_downloaded` | Checkbox | text (Yes, No) |
| `consent` | `contact_consent` | Text | |
| `doNotContact` | `do_not_contact` | Checkbox. **Required**: the team must not call a lead with this ticked | text (Yes, No) |
| `link` to the lead on our desk | `navispaces_link` | Website or Text | |
| `source`: always "NaviSpaces" | `contact_source` | Dropdown or Text | |

   If the workspace has its own names, set only the differences, on one line:
   `TELECRM_FIELDS='{"score":"heat","projects":{"name":"seen","type":"text"},"reasons":null}'`. `null` leaves a fact out;
   `phone` and `doNotContact` cannot be left out. If the number is already a lead there, these fields are overwritten,
   so set `"source":null` if the workspace keeps its own source.
2. Copies the enterprise ID from Settings, Website and API, into `TELECRM_ENTERPRISE_ID`.
3. There, under "API token" (or Integrations, Website), creates a token of type **Async** and puts it in `TELECRM_TOKEN`.
   It is shown once. A workspace may have three. A Sync token is refused. "Lead Recapture" is their choice: with
   "Always", each of our updates may mark the lead as a repeat, so "Never" or "Once a Day" is quieter.
4. For timeline entries (optional): creates a custom action with a text field whose API name is `note`, and gives us its
   ID, a number such as 1001, for `TELECRM_ACTION_CODE`.

**Switch it on.** Set `CRM_PROVIDER_NAME=TeleCRM` in `/etc/navispaces-deploy.env` and release (`REBUILD=1` if the commit
is live already), so the privacy notice names it. Put the `TELECRM_*` settings in `/etc/navispaces.env`, then run `try telecrm`
with your own number. **An HTTP 200 does not prove the fields were kept:** TeleCRM drops a field with an unknown name or
a wrong type and says nothing. Open the test lead in TeleCRM, compare it with the list the command prints, then
delete it. It has "do not contact" ticked. Then add `CRM_SENDER=telecrm` and restart the app.

**Existing leads** are not sent until something new happens. To queue those that may be contacted now:

```bash
cd /srv/navispaces/current
crm() { sudo node --env-file=/etc/navispaces.env scripts/sync-crm.mjs "$@"; }
crm --all --dry-run      # only counts them
crm --all                # queues them; the timer sends up to 200 every two minutes
```

**When it stops.** `sudo journalctl -u navispaces-crm -n 50` has the reason. A refused key (HTTP 403), the hourly limit
(429; TeleCRM allows 18,000 requests an hour for a token), a server fault, no answer or an unclear answer stops the
run and loses nothing. One lead refused three times is given up until the buyer does something new; its line on the desk
says so. "NOT TOLD that lead ... deleted their data" in the app's log means someone must mark that lead in TeleCRM by
hand: search there for the id, which is in the desk link.

**Switch it off.** Remove `CRM_SENDER` and restart. Leads already in TeleCRM stay there, and it is **no longer told**
when consent is withdrawn. If it is switched on again, those updates go then. For good, also remove
`CRM_PROVIDER_NAME`, release, and revoke the token in TeleCRM.

### Email to sales

Any provider that takes a POST of `from`, `to`, `subject` and `text` with a bearer key. Resend does: verify the sender
domain there (it gives DNS records to add), create a key that may only send, and set
`EMAIL_API_URL=https://api.resend.com/emails`, `EMAIL_API_KEY`, and `EMAIL_FROM`, an address on that domain. A 403
`validation_error` usually means the domain is not verified yet.

### Pictures: Cloudflare R2

1. Create the bucket and connect a custom domain to it, such as `media.navispaces.com`: that is `R2_PUBLIC_URL`. Do not
   use the `r2.dev` address, which Cloudflare limits and does not mean for real sites. Keep listing of the bucket off.
2. Create an R2 API token with "Object Read & Write" on that bucket only. The page shows an Access Key ID and a Secret
   Access Key: those are the two settings. (A token made through the API is different: its secret is the SHA-256 of the
   token's value.)
3. After `try storage` works, run `REBUILD=1 update.sh`, because the address is part of the Content-Security-Policy.

`SignatureDoesNotMatch` means the secret is wrong, `NoSuchBucket` the bucket name or account. If only the GET fails,
the public address is wrong. Set all of them or none: with one missing, pictures go to the server's own folder without
a warning. Pictures uploaded before the change stay where they were.

### Cache purge, Turnstile, IndexNow

- **Purge:** `CF_ZONE_ID` is on the zone's overview page. `CF_PURGE_TOKEN` is an API token with Zone, Cache Purge, Purge
  on this zone only. Code 10000 or HTTP 403 means the token lacks that right.
- **Turnstile:** add a widget for the site's host names. The site key goes in `NEXT_PUBLIC_TURNSTILE_SITE_KEY` (rebuild)
  and the secret in `TURNSTILE_SECRET`. There is no `try` command, because an answer can only come from a browser: ask
  for a code on the site. The log names a wrong secret as `invalid-input-secret`.
- **IndexNow:** no account. After go-live, `/indexnow-key.txt` must show the key. A 403 in the log means it does not.

## Cloudflare Access

Optional. Without it staff sign in with an email and a password (see "Staff"). Once either setting below is present,
Access is the only way in and passwords stop working.

Protects the staff pages; the app also checks Cloudflare's signed header and matches the email to the staff list.
In Zero Trust, add one self-hosted application covering `navispaces.com/desk`, `/api/desk`, `/admin` and `/api/admin`,
with a policy that allows the named staff emails. Put its audience tag in `CF_ACCESS_AUD`.

`CF_ACCESS_TEAM` is the team name alone, without `https://` or `.cloudflareaccess.com`. To check it, open
`https://TEAM.cloudflareaccess.com/cdn-cgi/access/certs`: it must show a list of keys. The app reads the keys there and
follows Cloudflare's changes of key by itself. Then sign in at `/desk`. "Not valid or has expired" straight after
signing in means a wrong `CF_ACCESS_AUD` or a server clock that is off; "not on the staff list" means Access works and the
person must be added below; "could not be checked" means the server cannot reach that address.

## Staff

Staff sign in at `/admin` or `/desk` with their email and a password they chose themselves. An admin adds people under
"Staff" in `/admin` and presses "Make a password link": the link works once, for 24 hours, and is shown once. Send it only
to that person. The same link is the answer to a forgotten password. A session lasts 12 hours. Choosing a new password or
being switched off ends every session. Five wrong passwords from one address close that email to it for 15 minutes.

The first admin is added with `scripts/staff.mjs` (`add`, `off`, `link`, `list`); `add` and `link` print such a link. On the server with PGlite (only one process can open the
database, so the app is stopped):

```bash
cd /srv/navispaces/current
sudo systemctl stop navispaces
sudo -u navispaces NODE_ENV=production DATA_DIR=/var/lib/navispaces node --experimental-strip-types scripts/staff.mjs add EMAIL "NAME" admin
sudo systemctl start navispaces
```

With Postgres the app can stay up:

```bash
cd /srv/navispaces/current
DATABASE_URL="$(sudo sed -n 's/^DATABASE_URL=//p' /etc/navispaces.env)" NODE_ENV=production node --experimental-strip-types scripts/staff.mjs add EMAIL "NAME" admin
```

## Import from RERA Inspector

Put the extract (`integrations/rera-inspector/README.md`) in a folder the `navispaces` user can read and set
`RERA_EXTRACT_DIR` to it. Then use `/admin`, "Imports": "Dry run" first, then "Run import". From the server with
Postgres:

```bash
cd /srv/navispaces/current
DATABASE_URL="$(sudo sed -n 's/^DATABASE_URL=//p' /etc/navispaces.env)" NODE_ENV=production npm run import:rera -- FOLDER --dry-run
```

With PGlite, stop the app first and use `DATA_DIR=/var/lib/navispaces` as under "Staff", with `ALLOW_EMBEDDED_DB=1`. An import never changes what
staff entered and never publishes a project.

Then open "Areas" in `/admin`. Each area starts with a rough outline drawn by a script, which counts for nothing. Correct
every edge and press "Save and confirm": only then are the imported positions inside it trusted.

Keep `NODE_ENV=production` in these commands. With it, a script that finds neither `DATABASE_URL` nor `DATA_DIR` stops,
instead of writing to a new, empty database in the current folder.

Every night `navispaces-import` does the same, once `RERA_EXTRACT_DIR` is set and `update.sh` has run. To have the
extract copied in first, set `RERA_EXTRACT_FETCH`. **Nothing makes that extract yet**: see `docs/known-issues.md`.

A run is refused when the registrations fell by more than 10% since the last good one, because that is usually a broken
extract. If the fall is real, an admin presses "Accept the fall" under "Imports", or add `--accept-fall` to
the command. The button accepts only the number it shows: if the extract has changed since, the run is refused again. Who accepted it is kept with the run and in the audit list. The next runs compare with the new number.

The import brings in only homes still being built: a registration in force, residential, 20 flats or more
(`inScope` in `lib/import/rules.ts`). A project it already holds is kept up to date whatever becomes of it. To clear
out what an older import brought in, stop the app, copy the database, and run `npm run import:prune` (it only counts)
and then `npm run import:prune -- --yes`. It never deletes a project that is public or that staff or a buyer touched.

Area outlines start as drafts. `/admin/areas/map` shows them all on one map with every imported position, and has
one button to confirm the drafts together.

## Load and size tests

Run on staging or a laptop, never on the live site. `scripts/scale-seed.mjs` fills a test Postgres with 4,000 invented
projects (`npm run db:sample -- --remove` takes them out; with `NODE_ENV=production` it also needs `--yes`). `scripts/load-test.mjs ADDRESS` signs in many invented
buyers; the comment at its top says which settings the server needs, and `--allow-remote` is needed for any address
but this machine. It leaves invented leads behind, so use a database you can throw away.

## Analytics

| What | Where it is set | Notes |
|---|---|---|
| Google Analytics | Google tag `GTM-5T46S9PC`, which sends to property `G-9BB79ERZ94` | Page views, scrolls and outbound clicks are collected by the tag itself. The app adds two events: `generate_lead` when a call back or WhatsApp chat is requested, and `login` after sign-in |
| Microsoft Clarity | Project `zx8h3yjv3q` | Records sessions. The sign-in box is masked |
| Search Console | Domain property `navispaces.com`, verified by a TXT record in Cloudflare DNS | Nothing in the code. Do not delete the `google-site-verification` record |

Both ids are in `lib/site.ts` and loaded by `components/Analytics.tsx`. They load only in a build made with
`SITE_URL=https://navispaces.com`, which is what `deploy/update.sh` does, so local and staging visits are not counted.
They never load on `/desk` or `/admin`, because those pages show buyers' phone numbers. A link between a public page
and a staff page must load the page afresh (`components/SiteLink.tsx`), or the scripts would keep running.

Never send a phone number in an event. To count call back requests as conversions, mark `generate_lead` as a key
event in the Analytics property.

## Backups

`scripts/backup.sh` runs nightly at 02:00 India time: it dumps the database, encrypts it to a public key, copies it to
S3-compatible object storage, checks the stored size, records the time for `/api/health`, and deletes copies older
than 35 days. With `DATABASE_URL` it uses `pg_dump`. With PGlite it stops the app for the few seconds the copy takes,
because the files belong to the one running process.

Without R2, uploaded pictures live in the media folder (`MEDIA_DIR`, or `media/` in the data folder) and must be in
the backup. The script includes it when it exists: inside the PGlite copy, or else as a separate `STAMP.media.tar.gz`
file. To restore that file, decrypt it and unpack it beside where the media folder belongs
(`sudo tar -xzf media.tar.gz -C /var/lib/navispaces`), then give it to the `navispaces` user. Pictures in R2 are not
copied by this script.

A nightly copy can lose up to a day of leads. The five-minute target needs managed Postgres with point-in-time
restore; this backup is then the second copy.

### Turn it on

1. On a laptop, never on the server, make a key pair: `age-keygen -o navispaces-backup.key` (or a gpg key). Keep the
   private key in the team's password manager and a second safe place. Without it the backups cannot be read.
2. Create a private bucket and an access key limited to it. A 35 day lifecycle rule on the bucket is a good second
   guard.
3. On the server:

   ```bash
   sudo apt-get install -y age postgresql-client   # or gnupg, already installed
   sudo snap install aws-cli --classic
   sudo install -m 600 /dev/null /etc/navispaces-backup.env
   sudo nano /etc/navispaces-backup.env
   ```

   ```
   BACKUP_S3_BUCKET=
   # R2 or other S3-compatible store. Leave the line out for AWS S3.
   BACKUP_S3_ENDPOINT=
   AWS_ACCESS_KEY_ID=
   AWS_SECRET_ACCESS_KEY=
   # On AWS, the bucket's region.
   AWS_DEFAULT_REGION=auto
   # Or BACKUP_GPG_KEY_FILE=/etc/navispaces-backup.pub.asc
   BACKUP_AGE_RECIPIENT=
   ```

   In this and the other settings files a comment needs its own line. After a value it becomes part of the value.

4. Run `update.sh` (it enables the timer), then run one now and read the result:

   ```bash
   sudo systemctl start navispaces-backup && sudo journalctl -u navispaces-backup -n 20 --no-pager
   ```

`pg_dump` must be the same major version as the database server or newer.

### Restore

Download the file to a safe machine, then decrypt it with the private key:

```bash
age -d -i navispaces-backup.key -o backup STAMP.pgdump.age      # or: gpg -d -o backup STAMP.pgdump.gpg
```

Postgres, into an empty database: `pg_restore --no-owner --dbname "$NEW_DATABASE_URL" backup`

PGlite: copy the decrypted `.tar.gz` to the server, then

```bash
sudo systemctl stop navispaces
sudo mv /var/lib/navispaces /var/lib/navispaces.old
sudo tar -xzf backup.tar.gz -C /var/lib
sudo chown -R navispaces:navispaces /var/lib/navispaces
sudo systemctl start navispaces
```

Delete the decrypted copy afterwards. It contains phone numbers. Before reopening the site after a restore, apply any
"delete my data" requests made since the backup was taken.

## Staging

A second small instance at `staging.navispaces.com`, where changes are tried and the client reviews them.

1. New Lightsail instance, set up as under "Set up a new server", with its own database (its own PGlite folder, or a
   separate Postgres database and user). Never copy live leads into it.
2. Its own secrets: new `OTP_KEY`, `JOB_KEY`, and `ALLOW_SCREEN_OTP=1` with `SCREEN_OTP_NUMBERS` unless testing real SMS.
   With its own PGlite folder, also `ALLOW_EMBEDDED_DB=1`, and `ALLOW_SAMPLE=1` for the invented projects.
3. In `/etc/navispaces-deploy.env`: `SITE_URL=https://staging.navispaces.com` and `DOMAIN=staging.navispaces.com`.
   Leave `CLOUDFLARE_API_TOKEN` out: a purge would clear the live site's cache.
4. Proxied A record `staging` to its address. The same origin certificate (`*.navispaces.com`) works.
5. Cloudflare Access application over the whole of `staging.navispaces.com`, allowing staff and the client's
   emails. It needs its own application and therefore its own `CF_ACCESS_AUD`. For scripted checks, add a service
   token and set `CF_ACCESS_CLIENT_ID` and `CF_ACCESS_CLIENT_SECRET` when running `check-release.sh`.

It releases with the same `update.sh`. SSL mode applies to the whole zone, so staging needs its certificate before
`ssl-strict`.

## Set up a new server

For a clean Ubuntu 24.04 server, as `ubuntu`.

1. Add swap. The build can run out of memory on a small server without it.

   ```bash
   sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile && echo "/swapfile none swap sw 0 0" | sudo tee -a /etc/fstab
   ```

2. Install Node 22 and nginx.

   ```bash
   sudo install -d -m 755 /etc/apt/keyrings
   curl -fsSL https://deb.nodesource.com/gpgkey/nodesource.gpg.key | sudo gpg --dearmor -o /etc/apt/keyrings/nodesource.gpg
   echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_22.x nodistro main" | sudo tee /etc/apt/sources.list.d/nodesource.list
   sudo apt-get update && sudo apt-get install -y nodejs nginx
   ```

3. Get the code and create the app's user and settings file.

   ```bash
   sudo install -d -o ubuntu -g ubuntu /srv/navispaces
   git clone https://github.com/bbhide/navispaces.git /srv/navispaces
   sudo useradd --system --home /var/lib/navispaces --shell /usr/sbin/nologin navispaces
   sudo install -m 600 /dev/null /etc/navispaces.env
   sudo nano /etc/navispaces.env     # see "Environment variables"
   ```

   The least it needs is `OTP_KEY`, `JOB_KEY`, and either `DATABASE_URL` or, for a demo, the settings in steps 3 and 4
   of "Before the first release of this branch". Without them the first release is refused. If any setting for
   `/etc/navispaces-deploy.env` is wanted, make that file the same way.

4. Tell nginx which addresses belong to Cloudflare, so rate limits apply per visitor. Repeat this if Cloudflare
   changes its ranges. `update.sh` stops when this file is missing, because all visitors would then share one set of
   limits. `ALLOW_NO_REALIP=1` overrides it for one run, for a server that is not behind Cloudflare.

   ```bash
   { for r in $(curl -fsS https://www.cloudflare.com/ips-v4) $(curl -fsS https://www.cloudflare.com/ips-v6); do echo "set_real_ip_from $r;"; done; echo "real_ip_header CF-Connecting-IP;"; } | sudo tee /etc/nginx/conf.d/cloudflare-realip.conf
   ```

5. Put the certificate files in place (see "Move to https all the way", step 2), link the nginx site, and deploy.
   `update.sh` installs the service, the site and the timers. Without the certificate files the site is served on port
   80 only; run `update.sh` again once they are there. For nightly backups, do "Backups" first, or run it again after.

   ```bash
   sudo touch /etc/nginx/sites-available/navispaces
   sudo ln -sf ../sites-available/navispaces /etc/nginx/sites-enabled/navispaces
   sudo systemctl daemon-reload
   /srv/navispaces/deploy/update.sh
   sudo systemctl enable navispaces
   ```

6. Open ports 443 (and 80, until `HTTPS_ONLY=1`) in the Lightsail firewall, then point the Cloudflare A record at the
   server.

To move existing leads, restore a backup (above). A backup of the built-in database goes into an empty
Postgres with `npm run db:copy`: unpack it and give its folder as `--from` ("Copy the data to Postgres").

## Go-live day

In this order. Nothing here is a code change. Do not start until the first three groups in
[docs/known-issues.md](docs/known-issues.md) are done, and a restore has been rehearsed in the last 30 days.

The day before:

1. **Back up** by hand and confirm the copy is off the server: `sudo systemctl start navispaces-backup`.
2. **`/etc/navispaces.env`, add:** `SMS_SENDER=msg91` with `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID` and
   `TURNSTILE_SECRET`, `ALERT_WEBHOOK`, `INDEXNOW_KEY`, `CF_ACCESS_TEAM`, `CF_ACCESS_AUD`, the `EMAIL_*`, `WHATSAPP_*`,
   `R2_*` and `CF_*` settings that are in use. `OTP_KEY` and `JOB_KEY` stay. **Not `DATABASE_URL` yet:** step 4 does
   that. Try each service by hand before the release ("Connect the outside services").
3. **`/etc/navispaces-deploy.env`, add:** every client fact in the table below, and `NEXT_PUBLIC_TURNSTILE_SITE_KEY`.
   Remove `DEMO_WALKTHROUGHS` if it is there. Leave `SITE_LIVE` and `CSP_ENFORCE` out for now.
4. **Close the site, copy its data to Postgres and switch over:** every command, in order, is under "Copy the data to
   Postgres" below. It ends with a release that needs a rebuild, so the site is down for that long.
5. **Check:** `curl -s http://127.0.0.1:3000/api/health` says `"database":"postgres"` and `"sampleData":false`, and the
   real leads are on `/desk`.
6. **Remove the sample**, projects and leads, if it was ever loaded into this database:

   ```bash
   cd /srv/navispaces/current
   export NODE_ENV=production DATABASE_URL="$(sudo sed -n 's/^DATABASE_URL=//p' /etc/navispaces.env)"
   npm run db:sample -- --remove            # says how much it would delete, deletes nothing, and ends with an error
   ```

   Once those numbers look right, in the same terminal. It cannot be undone:

   ```bash
   npm run db:sample -- --remove --yes
   unset NODE_ENV DATABASE_URL
   sudo systemctl restart navispaces && sleep 5
   curl -s http://127.0.0.1:3000/api/health      # "database":"postgres" and "sampleData":false
   ```

7. **Import** the RERA extract, a dry run first ("Import from RERA Inspector"). Check under "Imports" in `/admin` that
   the records were read in the last 45 days: older ones have no public page.
8. **Publish** the launch projects in `/admin`. A project's page there lists what is still missing under "Before this
   can be published", with a link to each part.
9. **Check while still closed**, from the laptop: `scripts/check-release.sh https://navispaces.com "$(git rev-parse HEAD)" --expect blocked`

On the day:

10. **`/etc/navispaces-deploy.env`, add** `SITE_LIVE=1` and `CSP_ENFORCE=1`. On the live server only, never on staging.
11. `REBUILD=1 /srv/navispaces/deploy/update.sh`. It stops before building if a fact the law requires is missing, and
    names it. It must not warn about any other client fact either. This takes off the banner and the
    `noindex`, opens `/robots.txt`, `/sitemap-index.xml` and `/llms.txt`, and enforces the Content-Security-Policy.
12. If it warned that the Cloudflare cache was not cleared, `deploy/cloudflare.sh purge`.
13. **Check:** `scripts/check-release.sh https://navispaces.com "$(git rev-parse HEAD)" --expect live`, with `JOB_KEY` set
    (without it the check fails). Every
    line must be `ok`. If only the assistant lines fail, a Cloudflare bot rule is turning those names away. The check
    uses their names from your own network, so Cloudflare may also refuse it as an impostor: look in Security, Events.
14. **By hand,** with the browser's console open: home, an area, a project (map and 3D building), compare, the
    calculator, sign-in with a real handset, a call back seen on `/desk`, then "Delete my data". The console must show
    no Content-Security-Policy error. This is the first time the Google and Clarity scripts meet the enforced policy:
    confirm a visit appears in Analytics (Realtime) and in Clarity. If they are blocked, take `CSP_ENFORCE` out,
    rebuild, and add the address the console names to `next.config.ts`.
15. **Submit** `https://navispaces.com/sitemap-index.xml` in Google Search Console and Bing Webmaster Tools.
16. Watch the alert webhook and `sudo journalctl -u navispaces -f` for the first hour. Ads only after a full week with
    no serious fault.

**To go back:** `deploy/rollback.sh` returns to the closed site at once, because the switches are built into each
release. Take `SITE_LIVE` out too, or the next release opens it again. `CSP_ENFORCE` can be taken out by itself.

Also settle, before that day: `public/tours/kalpataru-grande-a.html` is a real developer's walkthrough, shown nowhere
until permission is in writing. The file itself is in this public repository, so anyone can read it there. It must move
to private storage or be removed. Removing it does not take it out of the history, which is already public: the owner
decides whether to rewrite that too.

## Copy the data to Postgres

Once, on the day before go-live (step 4 above). `npm run db:copy` copies the real leads, their activity, consents, saved
projects, alerts and sign-ins, the staff list, the audit record and real projects. The Postgres must be new: do not
import, load the sample or add staff there first. The site must already run the release you are on. Tested on a laptop
against Postgres 16, not yet on the server.

1. **Stop the site**, and the jobs that would start it again. It stays down until step 6.

   ```bash
   sudo systemctl stop navispaces navispaces-retention.timer navispaces-import.timer navispaces-backup.timer
   ```

2. **Final backup** of the old database. Copy it off the server; it contains phone numbers.

   ```bash
   sudo tar -czf ~/navispaces-final-$(date +%F).tar.gz -C /var/lib navispaces
   ```

3. **Make the tables, and load the areas and places.** In one terminal, used for steps 3 to 5. The address is typed, not
   put in a file yet:

   ```bash
   cd /srv/navispaces/current
   export NODE_ENV=production
   read -rsp "Postgres address: " DATABASE_URL; export DATABASE_URL; echo
   npm run db:migrate
   npm run db:reference
   ```

4. **Dry run.** This is `npm run db:copy`, run as the user that owns the folder:

   ```bash
   copy() { sudo -u navispaces --preserve-env=DATABASE_URL,NODE_ENV node --experimental-strip-types --no-warnings scripts/copy-to-postgres.mjs --from /var/lib/navispaces "$@"; }
   copy
   ```

   It writes nothing and prints a table. "To copy" for `leads` must be the number of real buyers. Invented leads and
   projects, and what belongs to them, stay behind ("Sample, left"). If it says to look at `nodes`, areas that staff
   published or outlined differ from the ones just loaded, which are kept: do those again in `/admin` afterwards.

5. **Copy and check.** It must end with "Every table matches."

   ```bash
   copy --yes
   unset DATABASE_URL NODE_ENV
   ```

   It is all or nothing: after an error Postgres is as it was. The old database is only read. A second run is refused.

6. **Switch.** In `/etc/navispaces.env` add `DATABASE_URL`, and remove the two demo allowances, `ALLOW_EMBEDDED_DB` and
   `ALLOW_SAMPLE`, with `ALLOW_SCREEN_OTP` and `SCREEN_OTP_NUMBERS`. Then release, which also starts the jobs again:

   ```bash
   REBUILD=1 /srv/navispaces/deploy/update.sh
   ```

   If the app cannot start with these settings, the script puts the old release back; put the old settings back too, start
   the three timers of step 1 by hand, and read the log. Going back to the built-in database loses nothing only until
   the site is open on Postgres: nothing is copied the other way.

Pictures uploaded without R2 are files, not rows: they stay in `/var/lib/navispaces/media`, so keep that folder.

## Recovery rehearsal

Targets: **no more than five minutes of leads lost, and back within one hour.** Rehearse before go-live, then at
least monthly; the go-live list wants one within the last 30 days. Use a new instance and leave the live one alone.

1. Note the start time. Create the instance and follow "Set up a new server", from this file only.
2. Settings from the password manager, not from the old server. Do not copy `JOB_KEY`, the email settings or
   `MSG91_*` to a rehearsal: it must not message real people.
3. Database: with managed Postgres, restore to a new database at a chosen time (point-in-time restore in the
   provider's console) and point `DATABASE_URL` at it. With PGlite, restore the latest nightly backup.
4. Run `check-release.sh` against it (before DNS moves: `curl --resolve`, or a test host name).
5. Compare the newest lead and event times with the chosen restore time. The gap is the data lost.
6. In a real recovery, point the A record at the new server. In a rehearsal, destroy the instance and the restored
   database; they hold real phone numbers.

| Date | Who | Minutes to back up and running | Minutes of data lost | What was wrong with these steps |
|---|---|---|---|---|
| | | | | |

With PGlite and nightly copies the data target **cannot** be met (up to 24 hours lost). Record it as failed until
Postgres with point-in-time restore is in place.

## Runbook

| Role | Name | Phone |
|---|---|---|
| On call | [to be named] | [ ] |
| Backup for on call | [to be named] | [ ] |
| Data owner, decides on a breach | [to be named] | [ ] |
| Lawyer | [to be named] | [ ] |

### Alerts

`scripts/monitor.sh` runs on the server every five minutes. It checks `/api/health`, disk above 80%, a last backup
missing or older than 26 hours, and, with Postgres (`psql` installed), sign-in codes above four fifths of
`SMS_DAILY_CAP` in 24 hours. A fault is logged, and posted to `ALERT_WEBHOOK` at most once an hour for each fault.
Try it after setting the webhook: `sudo systemctl start navispaces-monitor && sudo journalctl -u navispaces-monitor -n 20`.

The app posts its own errors to the same webhook (`lib/report.ts`): faults on the server and those a visitor's
browser sends in. Each is also a line of JSON on stderr, so `journalctl` has them all. Personal data is removed
first. One fault is posted at most once in ten minutes, and no more than 20 posts about the server and 3 about browsers go
out in an hour; a restart resets the counts. Anyone can send in a browser error, so those have their own small share,
and their post gives only a count and the path: read the log for the rest. The app and the monitor read the same
`ALERT_WEBHOOK` from `/etc/navispaces.env`.

It cannot report a server that is down, so an outside monitor must also check `https://navispaces.com/api/health`
every minute and alert on anything but 200. That has to be set up in that service. The error rate and SMS failure
alerts below still need a tool to raise them.

| Alert | What to do |
|---|---|
| Health check failing | Open the site. `sudo systemctl status navispaces nginx`, then `sudo journalctl -u navispaces -n 100`. 503 means the database: check the provider, disk space and `DATABASE_URL`. If it began with a release, `rollback.sh` |
| Error rate high | Read the logs for the first error. If it began with a release, `rollback.sh` |
| SMS failures | The log shows the HTTP status and MSG91's error code: see the list under "Connect the outside services". Then check its balance, template status and service page |
| SMS spend near or above the ceiling | Someone is probably pumping messages. Check which addresses call `/api/otp/request`, check that Turnstile is on, lower `SMS_DAILY_CAP` and restart, block at Cloudflare |
| Disk above 80% | `df -h`, then `sudo du -sh /srv/navispaces/releases/* /var/lib/navispaces /var/log`. Remove releases that are not live; `sudo journalctl --vacuum-time=14d` |
| Last backup older than 26 hours | `systemctl list-timers navispaces-backup.timer`, `sudo journalctl -u navispaces-backup -n 50`, fix, then `sudo systemctl start navispaces-backup`. Confirm the app is running |

### Rotate a secret

After editing a settings file, `sudo systemctl restart navispaces`. Rotate at once when someone with access leaves.

| Secret | How |
|---|---|
| `DATABASE_URL` | New password or second database user at the provider, update the file, restart, remove the old one |
| `OTP_KEY` | Replace and restart. Codes already sent stop working; buyers ask again. Anything else hashed with it is reset too |
| `JOB_KEY` | Replace and restart |
| `WHATSAPP_API_TOKEN` | New token at the provider, replace, restart, revoke the old |
| `TELECRM_TOKEN` | New Async token in TeleCRM, replace, restart, delete the old |
| `ALERT_WEBHOOK` | New webhook in the chat tool, replace; no restart needed |
| `CF_PURGE_TOKEN`, `INDEXNOW_KEY` | Create new, replace, restart, revoke the old |
| `MSG91_AUTH_KEY` | New key in MSG91, replace, restart, delete the old key |
| `TURNSTILE_SECRET` | Rotate in Cloudflare Turnstile, replace, restart |
| `EMAIL_API_KEY` | New key at the email provider, replace, restart, delete the old |
| `CF_ACCESS_AUD` | Not a secret. Changes only if the Access application is recreated |
| `R2_*` | New R2 token, replace, restart, delete the old |
| Backup storage key | New key limited to the bucket, replace in the backup file, run a backup, delete the old |
| Backup encryption key | New pair, replace the public key, run a backup. Keep the old private key for 35 days |
| `CLOUDFLARE_API_TOKEN` | Create new, replace in the deploy file, revoke the old |
| Origin certificate | Create a new one in Cloudflare, replace the two files, `sudo nginx -t && sudo systemctl reload nginx`, revoke the old |
| SSH key | Replace in `~ubuntu/.ssh/authorized_keys` and in Lightsail |

### Remove a staff member

1. Switch them off under "Staff" in `/admin`, or `staff.mjs off EMAIL`. That ends their sessions. Their history stays.
2. If Cloudflare Access is used: remove the email from the Cloudflare Access policy, and revoke their sessions in Zero Trust.
3. Remove their access to Cloudflare, GitHub, AWS, MSG91, the email provider and the password manager.
4. Rotate any secret they could read. Reassign their open leads.

### Suspected breach of personal data

1. Tell the data owner, [name], at once. Start a written log with times.
2. Contain it: remove the access used, rotate secrets, block at Cloudflare, or stop the app
   (`sudo systemctl stop navispaces`).
3. Keep evidence before changing more: copy the logs (`journalctl`, nginx, Cloudflare), take a server snapshot and a
   database backup.
4. Work out what was read or changed, whose, and over what period.
5. [Lawyer] confirms who must be told (authorities and the people affected), by when, and in what words. Deadlines
   can be a few hours, so call them in the first hour.
6. [Name] sends the notices. Afterwards, write what happened and what changes.

## Troubleshooting

| What you see | Likely cause | What to do |
|---|---|---|
| Error 521 or 522 | Port closed, or nginx or the server is down | Check the Lightsail firewall, then `systemctl status nginx` |
| Error 525 or 526 | The certificate is missing, wrong or expired in Full (strict) | Check the files in `/etc/ssl/navispaces`, `sudo nginx -t` |
| "400 No required SSL certificate" | Authenticated Origin Pulls is off in Cloudflare | `cloudflare.sh aop` |
| Too many redirects | `HTTPS_ONLY=1` while SSL mode is Flexible | Set Full (strict), or remove `HTTPS_ONLY` and run `update.sh` |
| Error 502 | The app is not running or is restarting | `sudo systemctl status navispaces`, then the logs below |
| A page looks old or unstyled after a release | Cloudflare still holds the old page | `cloudflare.sh purge` |
| Sign-in does not stick | The page was opened over http | Turn on Always Use HTTPS |
| 429 on sign-in | More than about 10 code requests a minute from one address | Wait a minute |
| `DNS_PROBE_FINISHED_NXDOMAIN` on some networks | The domain recently moved nameservers and that internet provider still holds the old answer | It clears by itself, usually within hours. Until then, set the device's DNS to `1.1.1.1` or `8.8.8.8` |
| "Failed with result 'exit-code'" at each restart | Normal. Next.js exits with code 143 when systemd stops it | Nothing |

App logs, on the server:

```bash
sudo journalctl -u navispaces -n 100 --no-pager
```
