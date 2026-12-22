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
loads the sample projects and five sample leads when empty. `npm run reset` (server stopped) empties it.

To use `/desk` and `/admin` locally, add yourself as staff with the server stopped, then start it as that person:

    npm run staff -- add you@example.com "Your Name" admin
    STAFF_DEV_EMAIL=you@example.com npm run dev

`STAFF_DEV_EMAIL` is ignored in production, where staff sign in through Cloudflare Access.

## Commands

| Command | What it does |
|---|---|
| `npm test` | Runs the tests (vitest, each file on its own in-memory database) |
| `npm run typecheck`, `npm run lint` | Type check and lint |
| `npm run build && npm start` | The production build. `npm start` needs `OTP_KEY` |
| `npm run db:migrate` | Applies `db/migrations/` to the Postgres at `DATABASE_URL` |
| `npm run db:sample` | Loads the invented projects into the Postgres at `DATABASE_URL` |
| `npm run staff -- add\|off\|list` | Manages staff |
| `npm run retention` | Deletes what we no longer keep. With PGlite, stop the app first |
| `npm run alerts` | Asks the running app to send price and possession alerts. Needs `JOB_KEY` |
| `npm run escalate` | Asks the running app to chase unanswered callback requests. Needs `JOB_KEY` |

Every environment variable is listed in [DEPLOYMENT.md](DEPLOYMENT.md).

## How it is put together

- The catalogue is in the database: `db/migrations/` holds the schema, `lib/catalog.ts` reads it. Public pages show
  only publishable projects. Registration facts come from a RERA Inspector extract (`integrations/rera-inspector/`,
  `scripts/import-rera.mjs`); prices, pictures and publishing are done by staff in `/admin`.
- Buyers sign in with a mobile number and a one-time code, save projects, and can ask for alerts and a call back.
- Staff sign in through Cloudflare Access and are matched to the staff table, with roles `admin`, `sales` and `data`.
  `/desk` scores leads and shows the seven-day contact window; what staff do is logged.
- `lib/cost.ts` holds the cost maths, `lib/score.ts` the lead score and contact window.
- `data/places.json` is OpenStreetMap data (ODbL).
- The 3D building explorer is generated from a project's tower, floor and flat counts. The walkthrough built from a
  real developer's plans is shown only by a build made with `DEMO_WALKTHROUGHS=1`, until there is written permission.

## Before showing real projects

Publish real projects with their genuine MahaRERA numbers, add the agent registration number in `lib/site.ts`, and get
written permission for any developer images, plans or brochures.

## Deployment

The live site is https://navispaces.com. [DEPLOYMENT.md](DEPLOYMENT.md) covers how it is set up, how to
release a change, backups and troubleshooting. The server files are in `deploy/`.
