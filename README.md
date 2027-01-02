# NaviSpaces

Map-first property research for Navi Mumbai: projects on a map with 3D towers, an all-in cost calculator,
side-by-side comparison, connectivity to Mumbai, phone sign-in and a sales desk that scores leads.

The site is still closed to search engines and shows a prototype banner until it is built with `SITE_LIVE=1`. The
sample projects (names, developers, prices and registration numbers) are invented and labelled as such on screen.
Stations, schools, hospitals and malls are real, from OpenStreetMap.

## Run it

    npm install
    npm run dev          # http://localhost:3000

With no settings the database is PGlite, Postgres running inside the app, kept in `.data/`. It migrates itself and
loads the sample projects when empty (and, in development, five sample leads). `npm run reset` (server stopped)
empties it.

To use `/desk` and `/admin` locally, add yourself as staff with the server stopped, then start it as that person:

    npm run staff -- add you@example.com "Your Name" admin
    STAFF_DEV_EMAIL=you@example.com npm run dev

`STAFF_DEV_EMAIL` is ignored in production, where staff sign in with their email and a password.

## Commands

| Command | What it does |
|---|---|
| `npm test` | Runs the 444 tests (vitest, each file on its own in-memory database) |
| `npm run test:pg` | The same tests on a real Postgres at `TEST_DATABASE_URL` (default port 5433 on this computer, password `test`). Its user must be able to create databases |
| `npm run test:e2e` | Browser tests in Chromium. 136 of them, 2 need the internet and are skipped unless asked for |
| `npm run test:e2e:all` | The browser tests in all four browser profiles, about 300 in all |
| `npm run typecheck`, `npm run lint` | Type check and lint |
| `npm run build && npm start` | The production build. `npm start` needs `OTP_KEY`, and `DATABASE_URL` or `ALLOW_EMBEDDED_DB=1` |
| `npm run db:migrate` | Applies `db/migrations/` to the Postgres at `DATABASE_URL` |
| `npm run db:reference` | Loads the real stations, schools, hospitals and areas into the Postgres at `DATABASE_URL`. Deploys run it |
| `npm run db:sample` | Loads the invented projects into the Postgres at `DATABASE_URL`. `-- --remove` takes them out, and in production also needs `--yes` |
| `npm run import:rera -- <folder> [--dry-run] [--accept-fall] [--everything]` | Imports a RERA Inspector extract: only homes under construction with a registration in force and 20 flats or more. `--everything` also brings in the rest, held. With PGlite, stop the app first |
| `npm run import:prune [-- --yes]` | Deletes imported projects the import would no longer bring in, unless someone has published, edited or saved them. Says how many without `--yes`. Copy the database first |
| `npm run staff -- add\|off\|list` | Manages staff |
| `npm run retention` | Deletes what we no longer keep. With PGlite, stop the app first |
| `npm run alerts` | Asks the running app to send price and possession alerts. Needs `JOB_KEY` |
| `npm run crm:sync [-- --all [--dry-run]]` | Asks the running app to send waiting leads to TeleCRM. `--all` queues every lead that may be contacted. Needs `JOB_KEY` |
| `npm run escalate` | Asks the running app to chase unanswered callback requests. Needs `JOB_KEY` |

Two scripts test how the site copes with size and traffic. Use them on test databases only.

    DATABASE_URL=... node --experimental-strip-types --no-warnings scripts/scale-seed.mjs     # 4,000 invented projects
    node scripts/load-test.mjs http://localhost:3000 --buyers 100                            # sign in, browse, save

The load test needs codes shown on screen; the comment at the top of the script says how to set the server up.

Every environment variable is listed in [DEPLOYMENT.md](DEPLOYMENT.md). For the client's team:
[HANDOVER.md](HANDOVER.md), [docs/test-script.md](docs/test-script.md) and [docs/known-issues.md](docs/known-issues.md).

## How it is put together

- The catalogue is in the database: `db/migrations/` holds the schema, `lib/catalog.ts` reads it. Public pages show
  only publishable projects. Registration facts come from a RERA Inspector extract (`integrations/rera-inspector/`,
  `scripts/import-rera.mjs`); prices, pictures and publishing are done by staff in `/admin`.
- Buyers sign in with a mobile number and a one-time code, save projects, and can ask for alerts and a call back. A
  code is held for one number in one browser (a short-lived cookie, table `otp_codes`, migration `0070`).
- Staff sign in with an email and a password, or through Cloudflare Access where that is set up, and are matched to the staff table, with roles `admin`, `sales` and `data`.
  `/desk` scores leads and shows the seven-day contact window; what staff do is logged.
- `lib/cost.ts` holds the cost maths, `lib/score.ts` the lead score and contact window.
- `data/places.json` is OpenStreetMap data (ODbL).
- The 3D building explorer is generated from a project's tower, floor and flat counts. The walkthrough built from a
  real developer's plans is shown only by a build made with `DEMO_WALKTHROUGHS=1`, until there is written permission.

## Before showing real projects

Publish real projects with their genuine MahaRERA numbers, set the agent registration number (`AGENT_RERA_NUMBER`,
see [DEPLOYMENT.md](DEPLOYMENT.md)), and get
written permission for any developer images, plans or brochures.

## Deployment

The live site is https://navispaces.com. [DEPLOYMENT.md](DEPLOYMENT.md) covers how it is set up, how to
release a change, backups and troubleshooting. The server files are in `deploy/`.
