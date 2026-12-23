# RERA Inspector extract (version 1)

What crosses from RERA Inspector (`rerarating`) to NaviSpaces: MahaRERA register facts and prices from registered
agreements. NaviSpaces reads these files only. It never queries RERA Inspector's tables and never crawls its site.

Status: a proposal; nothing is installed in `rerarating`. The SELECTs have run read-only against a local copy of its
database (23 Dec 2026). That copy has been stripped of its detail filings (`project_details`: 10 projects, none here).
A server backup of 16 June 2026 beside it holds them for 846 of our 4,206 registrations; `export-from-backup.sh` joins
the two. The parts that read filings were compared by hand with the source rows of the 10 local projects, which found
three faults, now fixed: unit counts of 0 that mean "not filed", homes and shops of one type counted together, and a
certificate for one building read as the whole project finished (that one in `lib/import/rules.ts`).

## Files here

| File | What it is |
|---|---|
| `extract_v1.sql` | The views. Apply in `rerarating` (as a new `sql/` migration). |
| `export.sh` | The nightly dump to copy into `rerarating`. Not installed. |
| `export-local.sh` | The same SELECTs run read-only against the local `rera-postgres` container. Creates nothing there. |
| `export-from-backup.sh` | The same, with the detail filings of a RERA Inspector backup added, in a scratch database it drops afterwards. |
| `fixture/` | Invented data in the export format (`"synthetic": true`), for building the import. |
| `fixture/generate.mjs` | Rebuilds the fixture by running the real views. `node integrations/rera-inspector/fixture/generate.mjs` |

Real extracts go in the git-ignored `.data/rera-extract/`, never in tracked folders. This repository is public.

## Format

One `<name>.ndjson` per view (`navispaces_extract_v1_<name>`), one JSON object per line, plus `manifest.json`:

```json
{ "extract": "navispaces_extract", "version": 1, "generated_at": "2026-12-23T00:00:00Z", "synthetic": false,
  "files": [ { "name": "phases.ndjson", "rows": 0, "sha256": "..." } ] }
```

Dates are `YYYY-MM-DD` strings, times ISO 8601, areas sq ft of carpet, money whole rupees, rates rupees per sq ft.
A missing fact is `null`, never `0`. The import should check version, row counts and checksums, and refuse a run
whose `phases` count falls by more than 10%.

`phases` is the master file: one row per MahaRERA registration, keyed by `registration_no`. A NaviSpaces project is
all phases with the same `project_key`. There is no separate projects file. `project_key` can change when RERA
Inspector regroups, so match on registration numbers first.

## Fallbacks when the filings are not held

`project_score` also carries plain register facts. No score, band or factor is read from it.

| Field | Fallback |
|---|---|
| `current_completion_date`, `original_completion_date`, `revision_count`, `is_lapsed` | `project_score.possession_date`, `.original_completion`, `.revision_count`, `.is_lapsed` |
| `completion_evidence` | `materialized` when `project_score.is_complete` |
| `total_units`, `sold_units`, `unsold_units` | `project_sales_velocity` |
| `read_at` | `project_progress.as_of` |
| `registration_date` | payload getProjectGeneralDetailsByProjectId `reraRegistrationDate`, null when it is not a real date |

`status`, `project_type`, `is_deregistered`, `is_in_abeyance`, `residential_units` and the tower
fields have no fallback and are null. A null `status` or `is_deregistered` means unknown, not "live".

## Fields and sources

"payload X" means `project_details.payload` for `api_name = X` with `ok`.

### phases.ndjson

| Field | Source |
|---|---|
| `registration_no` | `projects.registration_no` (upper-cased) |
| `project_key` | `project_group_member.group_slug`, else the registration number lower-cased |
| `project_name` | `project_group_catalog.display_name`, else `projects.name` |
| `rera_project_id` | `projects.project_id` |
| `phase_name`, `promoter_name` | `projects.name`, `projects.promoter_name` |
| `brand_slug`, `brand_name` | `project_brand.brand_slug`, else `promoter_brand.brand_slug` (by `project_enrichment.user_profile_id`); `promoter_brand_catalog.display_name` |
| `project_type` | payload getProjectAndAssociatedPromoterDetails `projectDetails.projectGeneralDetails.projectTypeName`, else getProjectGeneralDetailsByProjectId `projectTypeName` |
| `status` | payload getProjectCurrentStatus `coreStatus.statusName`, else the general details status text |
| `is_lapsed` | payload getProjectGeneralDetailsByProjectId `isProjectLapsed`, or `project_score.is_lapsed`: either one counts |
| `is_deregistered`, `is_in_abeyance` | payload getProjectCurrentStatus `coreStatus` |
| `completion_evidence` | `portal_status`, `status_text`, `oc_document`, `form4` or null. Document names from getUploadedDocuments and getMigratedDocuments |
| `registration_date` | `projects.rera_registration_date` |
| `original_completion_date`, `revision_count` | payload getProjectPreviousExtensionDetails. Original is null when there is no extension: use current |
| `current_completion_date` | latest of the extension dates and `projectGeneralDetails.projectProposeComplitionDate` |
| `tower_count`, `max_floors_proposed`, `max_floors_sanctioned`, `residential_units`, `non_residential_units` | payload getBuildingWingUnitSummary |
| `total_units` | same, else the number of unit rows. Most older filings have no unit list and MahaRERA sends 0; that is null here, and so are the homes and shops |
| `sold_units` (sold or booked), `unsold_units` | payload getProjectBuildingWingsFloorUnit `unitSellStatusName`. Mortgage, rehab and reserved units are in neither |
| `locality`, `taluka`, `district`, `pincode` | `projects.locality` (filed village), `.location`, `.district`, `.pincode` |
| `region` | `navi-mumbai-thane` or `panvel-uran`, from the filter below |
| `lat`, `lng` | `project_geo.lat`, `.lng`; null for pincode-centre guesses |
| `geo_source` | `project_geo.source`: `geotag`, `places`, `nominatim`, `pinloc-centroid` |
| `geo_confidence`, `geo_corroboration_m` | `project_geo.confidence` (`high`, `medium`, `low`), `.corroboration_m` |
| `pin_audit_verdict`, `verified_lat`, `verified_lng` | `pin_audit` (a hand-checked sample: `exact`, `near`, `wrong`, `unverifiable`) |
| `maharera_url` | `projects.detail_url` |
| `rera_inspector_url` | `https://www.rerainspector.com/` + registration number (the site redirects to the project) |
| `read_at` | `project_enrichment.enriched_at`: when the detail filings were last read; null if never |

### Other files

All carry `registration_no` except `locality_prices`.

| File | Fields | Source |
|---|---|---|
| `buildings` | `building_name`, `floors_proposed`, `floors_sanctioned`, `total_units`, `residential_units` | payload getBuildingWingUnitSummary `advertisedBuildingNameNumber`, `noOfBuildingWingFloorProposed`, `noOfBuildingWingFloorSanctioned`, `totalUnitCount`, `residentialUnitCount` |
| `unit_mix` | `unit_type`, `is_residential`, `total_units`, `sold_units`, `unsold_units`, `carpet_min_sqft`, `carpet_max_sqft` | payload getProjectBuildingWingsFloorUnit, grouped by `unitTypeName` and `isResidential`; `unitCarpetAreaSqmts` |
| `possession_revisions` | `seq`, `application_no`, `original_date`, `revised_date` | payload getProjectPreviousExtensionDetails |
| `progress` | `as_of`, `total_stages`, `tracked_stages`, `completed_stages`, `avg_pct`, `furthest_stage`, `furthest_pct`, `stages` (`id`, `name`, `pct`) | `project_progress` |
| `prices` | `quarter`, `sales_count`, `median_rate_psf`, `p25_rate_psf`, `p75_rate_psf`, `median_consideration` | `project_price_stats` (`n` is `sales_count`; 3 or more sales per quarter) |
| `locality_prices` | `scope_kind` (`pincode`, `pinloc`), `scope_key`, `quarter`, `n_projects`, `n_sales`, `median_rate_psf` | `locality_price_index` |

Left out on purpose: health scores, AI text, complaints, litigation, delay reasons, photos, Google Places fields,
promoter identifiers, unit numbers, and `project_flat_sales` (read by a model out of complaint orders, not the register).

## The filter

A registration is included when either rule holds (text compared lower-cased and trimmed):

1. `district = raigad` or `raigarh` (MahaRERA writes Raigarh) and the taluka is Panvel or Uran.
2. `district = thane`, taluka Thane or CTSO Thane, and any of: pincode 400614, 400701, 400703, 400705, 400706, 400708,
   400709 or 400710 (village not Kalwa); village Airoli, Ghansoli, Koparkharane, Kopar Khairane, Turbhe, Vashi,
   Sanpada, Juinagar, Nerul, Belapur, Kukshet, Pawne or Pawane; village "Navi Mumbai" (pincode not 400605 or 400615).
3. `district = thane`, village "Navi Mumbai", pincode 400702, 400707, 410206, 410208, 410209, 410210 or 410218.

Checked against the local copy:

- The Thane taluka also holds Thane city and Mira-Bhayandar, so it is filtered by pincode or village.
- Many filings give the village as just "Navi Mumbai". Those with a Panvel or Uran pincode under Thane district are
  included as `panvel-uran`.
- All of Panvel and Uran talukas is included, rural villages too. Node boundaries (plan step 3) narrow it.
- Khalapur and Karjat talukas are out, including filings there that carry a Panvel pincode.
- A project filed under another district is missed.
- The filter does not apply tiers. Lapsed, plotted, commercial, small and finished projects are all exported.

## Running the export

```sh
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f extract_v1.sql   # once, in rerarating
DATABASE_URL=... ./export.sh /path/to/out                    # nightly
```

Where Postgres runs in Docker: `PSQL="docker exec -i rera-postgres psql -U rera -d rera" ./export.sh /path/to/out`.
Uploading the folder to object storage is still to be written. A read-only database role with `select` on these
views alone would keep the boundary enforced (grant nothing on `navispaces_extract_v1_unit_rows`).

The sales-derived tables (`project_price_stats`, `project_progress`, `locality_price_index`, `project_geo`) are
materialised by RERA Inspector's own jobs, so their freshness follows those jobs, not this export.
