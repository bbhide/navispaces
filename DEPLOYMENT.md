# Deployment

Live site: https://navispaces.com

https://www.navispaces.com and the address it was first tested on, https://navispaces.reraready.site, forward to it
page for page. That is set in `deploy/nginx.conf`.

This repo is public, so the server address and every secret are left out on purpose. Commands below use `SERVER` for
the server's IP address, which is on the instance page in the Lightsail console.

**Not yet run on a server:** the releases layout, rollback, TLS, backups, the Cloudflare script, staging and the
recovery procedure below were written and checked on a laptop only. Try each on staging first and fix this file.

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
| Scheduled jobs | `navispaces-*.timer`: `backup`, `retention`, `import`, `escalate`, `alerts`, `monitor` | See "Scheduled jobs" |
| Settings | `/etc/navispaces.env` and two more, below | Readable by root only, never committed |
| Database | `/var/lib/navispaces` (PGlite), or Postgres when `DATABASE_URL` is set | |

The map uses OpenStreetMap data served by OpenFreeMap. It needs no API key and no Google Maps account.

## Release a change

Every change goes laptop, GitHub, server, in that order. Nothing is copied to the server or edited on it.

1. Commit and push to `main` from the laptop:

   ```bash
   git add -A && git commit -m "What changed" && git push
   ```

2. Wait for the GitHub Actions run to go green, then on the server:

   ```bash
   ssh ubuntu@SERVER /srv/navispaces/deploy/update.sh
   ```

3. From the laptop, run the checks in "Check a release".

What `update.sh` does, in order:

1. Stops if files were edited on the server, then pulls `main`. It also stops if nginx does not have Cloudflare's
   address list (`/etc/nginx/conf.d/cloudflare-realip.conf`, see "Set up a new server", step 4), because all visitors
   would then share one set of limits. Check the file is on the server before the first release with this rule.
2. Refuses a commit whose GitHub Actions run is failing, unfinished or missing. If it cannot ask GitHub (no `gh` and
   no `GITHUB_TOKEN`), it warns and carries on. `SKIP_CI_CHECK=1` overrides it in an emergency.
3. Builds in `releases/<commit>`. The running site is not touched. A failed build leaves nothing behind.
4. With `DATABASE_URL` set, runs `npm run db:migrate` and then `npm run db:reference` before the build and the
   switch. The second loads what is real whatever projects there are: stations, schools, hospitals and areas. It
   writes only what differs, and removing the sample leaves it.
5. Points `current` at the new release, restarts, and asks `/api/health` for the new commit. If that fails, it puts
   the previous release back by itself.
6. Clears the Cloudflare cache, installs nginx config and timers if they changed, and removes old releases.

The restart takes a few seconds, during which nginx answers 502.

After changing `/etc/navispaces.env`, run `sudo systemctl restart navispaces`. After changing a `NEXT_PUBLIC_*`
value, `DATABASE_URL`, or anything marked "Build" below, run `REBUILD=1 /srv/navispaces/deploy/update.sh`, because they are used at build
time.

**Migrations are forward only and are not undone by a rollback.** A migration must leave the previous release
working: add first, remove in a later release.

### The first release with this layout

The server as it is today builds and runs inside `/srv/navispaces`. The next ordinary `update.sh` moves it: the old
script pulls, hands over to the new one, which builds under `releases/` while the old build keeps serving, then
changes the service to run from `current`. If the new release does not pass the health check, the old service file is
put back and the old build serves again. The old `.next` and `node_modules` are removed on the release after that.

### Before the first release of this branch

The release changes what the app needs, so do these **before** it, in this order:

1. Take a backup by hand and copy it off the server (the database changes are not undone by the fallback):

   ```bash
   sudo systemctl stop navispaces; sudo tar -czf ~/navispaces-$(date +%F).tar.gz -C /var/lib navispaces; sudo systemctl start navispaces
   ```

2. Add to `/etc/navispaces.env`: `OTP_KEY` (`openssl rand -hex 32`), `JOB_KEY` (`openssl rand -hex 16`), and either
   the `MSG91_*` and Turnstile settings with `SMS_SENDER=msg91`, or, only while the site is a demo, `ALLOW_SCREEN_OTP=1`
   with `SCREEN_OTP_NUMBERS`. Without one of these, nobody can sign in. See "Sign-in while the site is a demo".
3. While the site is a demo on the built-in database, add `ALLOW_EMBEDDED_DB=1` and `ALLOW_SAMPLE=1` to the same file.
   Without the first the app **refuses to start** unless `DATABASE_URL` is set, and `update.sh` puts the old release
   back. Without the second an empty database stays empty instead of filling with the invented projects, and `update.sh`
   puts the old release back for that too, naming the setting. Remove both
   lines on the day `DATABASE_URL` is set: with them gone, a lost `DATABASE_URL` stops the site instead of moving it,
   unnoticed, to an empty local database.
4. Set up Cloudflare Access (below) and add `CF_ACCESS_TEAM` and `CF_ACCESS_AUD`. Until then `/desk` and `/admin` are
   closed to everyone.
5. Release, then add the first admin ("Staff").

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
| `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID` | The SMS provider's key and DLT template | Run | `msg91` fails: no codes are sent |
| `SMS_DAILY_CAP` | Ceiling on sign-in codes in 24 hours | Run | 500 |
| `TURNSTILE_SECRET` | Cloudflare Turnstile check before a code is sent. Set with `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, or neither | Run | No check on `screen`. With `msg91` in production, no codes are sent |
| `CF_ACCESS_TEAM` | Cloudflare Access team name (the part before `.cloudflareaccess.com`) | Run | Staff pages are closed to everyone |
| `CF_ACCESS_AUD` | Audience tag of the Access application | Run | Staff pages are closed to everyone |
| `STAFF_DEV_EMAIL` | Local development only: signs this staff member in | Run | No effect. Ignored in production |
| `NOTIFY_SENDER` | How sales are told of callbacks: `email`, or `log` (development) | Run | `email` in production, `log` otherwise |
| `EMAIL_API_URL`, `EMAIL_API_KEY`, `EMAIL_FROM` | The email provider for those messages | Run | Nothing is sent; retried by the escalation job |
| `WHATSAPP_SENDER` | `template` for real messages, `log` (development) | Run | `template` in production, `log` otherwise |
| `WHATSAPP_API_URL`, `WHATSAPP_API_TOKEN`, `WHATSAPP_ALERT_TEMPLATE` | The WhatsApp provider and approved template for alerts | Run | Alerts stay queued and are dropped after 7 days |
| `WHATSAPP_TEMPLATE_LANG` | Language code of that template | Run | `en` |
| `ALERTS_DAILY_CEILING` | Most alerts sent a day, to everyone | Run | 500. A value that is not a number stops sending |
| `JOB_KEY` | Lets the escalation and alert timers call the app, and shows the detail of `/api/health` | Run | Those routes answer 503 and the timers stay off |
| `APP_URL` | Where the two job scripts call the app | Run | `http://127.0.0.1:3000` |
| `CF_ZONE_ID`, `CF_PURGE_TOKEN` | The zone, and a token that may purge its cache. Changed pages are cleared from Cloudflare after a save, 30 addresses a call; above 600 the whole cache is cleared. Both or neither | Run | Old pages are served until they expire |
| `R2_ACCOUNT_ID` | Cloudflare account that holds the picture bucket; part of the upload address | Run | See below |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | R2 token that signs uploads and deletes | Run | See below |
| `R2_BUCKET` | Bucket the pictures are written to | Run | See below |
| `R2_PUBLIC_URL` | Public address the bucket is served from; picture links start with it. Its origin is also allowed in the Content-Security-Policy, which is fixed at build time; `update.sh` passes it to the build, so run `REBUILD=1 update.sh` after changing it | Run and build | Unless all five `R2_*` are set, pictures are kept on the server |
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
| `DEMO_WALKTHROUGHS` | `1` shows the walkthrough made from a developer's plans. Staging only until permission is in writing | Build | Those pages and `/tours/` answer 404 |
| `NEXT_PUBLIC_*` | Public values compiled into pages. `NEXT_PUBLIC_TURNSTILE_SITE_KEY` shows the Turnstile widget. May also be in `navispaces.env` | Build | No widget |
| `DOMAIN` | Host name put into the nginx config | Deploy | `navispaces.com` |
| `HTTPS_ONLY` | `1` makes port 80 redirect only. Set only after SSL mode is Full (strict) | Deploy | Port 80 serves the site |
| `GITHUB_TOKEN`, `GITHUB_REPO` | For the CI check. A fine-grained token with read access to Actions | Deploy | Uses `gh` if signed in, else warns and skips |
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
| `WHATSAPP_SALES_NUMBER` | The sales number "Chat on WhatsApp" opens, with the country code. It is public | Build | The request is recorded and no chat opens |
| `LEGAL_APPROVED` | `1` once a lawyer has approved the privacy notice and the terms | Build | Both say "Draft, awaiting legal review" |
| `RATES_CONFIRMED_ON` | The day an accountant signed off the rates in `lib/cost.ts`, as YYYY-MM-DD. Any other form stops the build | Build | "still to be confirmed" |

Set for one command only: `SKIP_CI_CHECK=1`, `REBUILD=1`, `ALLOW_NO_REALIP=1` (`update.sh`); `CF_HOST`, `DRY_RUN=1` (`cloudflare.sh`);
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

## Cloudflare Access

Protects the staff pages; the app also checks Cloudflare's signed header and matches the email to the staff list.
In Zero Trust, add one self-hosted application covering `navispaces.com/desk`, `/api/desk`, `/admin` and `/api/admin`,
with a policy that allows the named staff emails. Put its audience tag in `CF_ACCESS_AUD`.

## Staff

Staff are added with `scripts/staff.mjs` (`add`, `off`, `list`). On the server with PGlite (only one process can open the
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

Keep `NODE_ENV=production` in these commands. With it, a script that finds neither `DATABASE_URL` nor `DATA_DIR` stops,
instead of writing to a new, empty database in the current folder.

Every night `navispaces-import` does the same, once `RERA_EXTRACT_DIR` is set and `update.sh` has run. To have the
extract copied in first, set `RERA_EXTRACT_FETCH`. **Nothing makes that extract yet**: see `docs/known-issues.md`.

A run is refused when the registrations fell by more than 10% since the last good one, because that is usually a broken
extract. If the fall is real, an admin presses "Accept the fall" under "Imports", or add `--accept-fall` to
the command. The button accepts only the number it shows: if the extract has changed since, the run is refused again. Who accepted it is kept with the run and in the audit list. The next runs compare with the new number.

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
   BACKUP_S3_ENDPOINT=          # R2 or other S3-compatible store; leave the line out for AWS S3
   AWS_ACCESS_KEY_ID=
   AWS_SECRET_ACCESS_KEY=
   AWS_DEFAULT_REGION=auto      # the bucket's region on AWS
   BACKUP_AGE_RECIPIENT=        # or BACKUP_GPG_KEY_FILE=/etc/navispaces-backup.pub.asc
   ```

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
   sudo apt-get update && sudo apt-get install -y nodejs nginx rsync
   ```

3. Get the code and create the app's user and settings file.

   ```bash
   sudo install -d -o ubuntu -g ubuntu /srv/navispaces
   git clone https://github.com/bbhide/navispaces.git /srv/navispaces
   sudo useradd --system --home /var/lib/navispaces --shell /usr/sbin/nologin navispaces
   sudo install -m 600 /dev/null /etc/navispaces.env
   sudo nano /etc/navispaces.env     # see "Environment variables"
   ```

4. Tell nginx which addresses belong to Cloudflare, so rate limits apply per visitor. Repeat this if Cloudflare
   changes its ranges. `update.sh` stops when this file is missing, because all visitors would then share one set of
   limits. `ALLOW_NO_REALIP=1` overrides it for one run, for a server that is not behind Cloudflare.

   ```bash
   { for r in $(curl -fsS https://www.cloudflare.com/ips-v4) $(curl -fsS https://www.cloudflare.com/ips-v6); do echo "set_real_ip_from $r;"; done; echo "real_ip_header CF-Connecting-IP;"; } | sudo tee /etc/nginx/conf.d/cloudflare-realip.conf
   ```

5. Put the certificate files in place (see "Move to https all the way", step 2), link the nginx site, and deploy.
   `update.sh` installs the service, the site and the timers.

   ```bash
   sudo touch /etc/nginx/sites-available/navispaces
   sudo ln -sf ../sites-available/navispaces /etc/nginx/sites-enabled/navispaces
   sudo systemctl daemon-reload
   /srv/navispaces/deploy/update.sh
   sudo systemctl enable navispaces
   ```

6. Open ports 443 (and 80, until `HTTPS_ONLY=1`) in the Lightsail firewall, then point the Cloudflare A record at the
   server.

To move existing leads, restore a backup (above).

## Go-live day

In this order. Nothing here is a code change. Do not start until the first three groups in
[docs/known-issues.md](docs/known-issues.md) are done, and a restore has been rehearsed in the last 30 days.

The day before:

1. **Back up** by hand and confirm the copy is off the server: `sudo systemctl start navispaces-backup`.
2. **`/etc/navispaces.env`, add:** `DATABASE_URL`, `SMS_SENDER=msg91` with `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID` and
   `TURNSTILE_SECRET`, `ALERT_WEBHOOK`, `INDEXNOW_KEY`, `CF_ACCESS_TEAM`, `CF_ACCESS_AUD`, the `EMAIL_*`, `WHATSAPP_*`,
   `R2_*` and `CF_*` settings that are in use. `OTP_KEY` and `JOB_KEY` stay.
3. **The same file, remove:** `ALLOW_EMBEDDED_DB`, `ALLOW_SAMPLE`, `ALLOW_SCREEN_OTP`, `SCREEN_OTP_NUMBERS`.
4. **`/etc/navispaces-deploy.env`, add:** every client fact in the table below, and `NEXT_PUBLIC_TURNSTILE_SITE_KEY`.
   Remove `DEMO_WALKTHROUGHS` if it is there. Leave `SITE_LIVE` and `CSP_ENFORCE` out for now.
5. **Release:** `REBUILD=1 /srv/navispaces/deploy/update.sh`. If the app cannot start with these settings, the script
   puts the old release back; put the old settings back too, and read the log.
6. **Remove the sample**, projects and leads, if it was ever loaded into this database:

   ```bash
   cd /srv/navispaces/current
   export NODE_ENV=production DATABASE_URL="$(sudo sed -n 's/^DATABASE_URL=//p' /etc/navispaces.env)"
   npm run db:sample -- --remove            # says how much it would delete, and deletes nothing
   npm run db:sample -- --remove --yes      # once those numbers look right. It cannot be undone
   unset NODE_ENV DATABASE_URL
   sudo systemctl restart navispaces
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
| SMS failures | Check the MSG91 balance, template status and service page. The log shows the HTTP status |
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
| `ALERT_WEBHOOK` | New webhook in the chat tool, replace; no restart needed |
| `CF_PURGE_TOKEN`, `INDEXNOW_KEY` | Create new, replace, restart, revoke the old |
| `MSG91_AUTH_KEY` | New key in MSG91, replace, restart, delete the old key |
| `TURNSTILE_SECRET` | Rotate in Cloudflare Turnstile, replace, restart |
| `EMAIL_API_KEY` | New key at the email provider, replace, restart, delete the old |
| `CF_ACCESS_AUD` | Not a secret. Changes only if the Access application is recreated |
| `R2_*` | New R2 token, replace, restart, delete the old |
| Backup storage key | New key limited to the bucket, replace in the backup file, run a backup, delete the old |
| Backup encryption key | New pair, replace the public key, run a backup. Keep the old private key for 35 days |
| `GITHUB_TOKEN`, `CLOUDFLARE_API_TOKEN` | Create new, replace in the deploy file, revoke the old |
| Origin certificate | Create a new one in Cloudflare, replace the two files, `sudo nginx -t && sudo systemctl reload nginx`, revoke the old |
| SSH key | Replace in `~ubuntu/.ssh/authorized_keys` and in Lightsail |

### Remove a staff member

1. `staff.mjs off EMAIL` (see "Staff"). Their history stays.
2. Remove the email from the Cloudflare Access policy, and revoke their sessions in Zero Trust.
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
