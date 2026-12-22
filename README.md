# NaviSpaces

Map-first property research for Navi Mumbai: projects on a map with 3D towers, an all-in cost calculator,
side-by-side comparison, connectivity to Mumbai, phone sign-in and a sales desk that scores leads.

This is a working prototype. Everything about the projects is sample data: names, developers, prices and registration numbers are invented and
labelled as such on screen. Stations, schools, hospitals and malls are real, from OpenStreetMap.

## Run it

    npm install
    npm run dev          # http://localhost:3000

`npm run build && npm start` runs the production build. `npm run reset` (with the server stopped) empties the
database, so the sales desk goes back to the five sample leads.

## Settings

| Variable | What it does |
|---|---|
| `DESK_KEY` | Key the sales desk (`/desk`) asks for. In production the desk stays locked until this is set |
| `SITE_URL` | Public address, used in the sitemap and page metadata. Read at build time |
| `DATA_DIR` | Folder for the database. Defaults to `.data/` |

## What is real and what is simplified

| Part | In the prototype | In the build |
|---|---|---|
| Map, filters, clusters, 3D towers | Working. MapLibre with OpenFreeMap tiles, so no API key is needed. Towers are blocks sized from tower and floor counts | Real footprints where available |
| All-in cost | Working, standard Navi Mumbai rates in `lib/cost.ts` | Rates confirmed by an accountant, per-project charges from cost sheets |
| Comparison | Working for any two projects | Same |
| Phone sign-in | Working, but the code is shown on screen | SMS through a registered sender and template |
| Consent | Two optional boxes, recorded with wording and time; editable; data can be deleted | Same |
| Activity tracking and lead score | Working, including activity from before sign-in | Weights tuned on real bookings |
| Sales desk | Working, refreshes every 3 seconds, shows the seven-day contact window | Staff login, assignment, export |
| Area and filter pages | Titles, descriptions and structured data generated from the catalogue; filter pages need 3+ projects | Same, for all nodes |
| Sitemap | Generated at `/sitemap.xml` | Same, split by page type |
| Search engines | Blocked (`robots.txt` and noindex) because the data is sample data | Open |
| Major connectivity | Real road, rail and metro positions from OpenStreetMap; drive distances and off-peak times from OSRM routing (`scripts/make_connectivity.py`) | Peak-hour times from a traffic-aware source; works-in-progress list kept current |
| Price history | Sample series | Dated price checks and ready-reckoner rates |
| Database | Postgres running inside the app (PGlite), file in `.data/` | Hosted Postgres; only `lib/db.ts` changes |
| Project data | `data/projects.json`, built by `scripts/make_data.py` | Admin screens |
| Explore the building (3D) | Working on listings marked `tour3d`, the ones whose builder pays. Towers, floors and flats are generated from the project's counts in `lib/building.ts`, not from drawings | Layouts from the developer's drawings; the flag set from the builder's plan |
| Elevations | Drawn from tower and floor counts | Developer images, used with permission |

Not built: admin, alerts, saved lists, guides, property-rate pages, other nodes, investor report, CRM export.

## Where things are

- `app/` pages and API routes. `app/api/otp`, `app/api/events`, `app/api/desk` are the lead pipeline.
- `lib/catalog.ts` reads the catalogue; `lib/cost.ts` the cost maths; `lib/score.ts` the lead score and contact window;
  `lib/filters.ts` the list of filter pages that exist as URLs; `lib/db.ts` the schema and sample leads.
- `components/Search.tsx` and `components/MapView.tsx` the map search; `components/Desk.tsx` the sales desk.
- `data/places.json` is OpenStreetMap data (ODbL). Regenerate with `python3 scripts/make_data.py <overpass.json>`.

## Before showing real projects

Replace `data/projects.json` with real projects and their genuine MahaRERA numbers, add the agent registration
number in `lib/site.ts`, and get written permission for any developer images or brochures.

## Deployment

The live site is https://navispaces.reraready.site. [DEPLOYMENT.md](DEPLOYMENT.md) covers how it is set up, how to
release a change, backups and troubleshooting. The server files are in `deploy/`.
