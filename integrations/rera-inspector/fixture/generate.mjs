// Builds the synthetic fixture by running extract_v1.sql over invented source rows in an in-memory PGlite, so the
// fixture has exactly the shape the real views produce. Every name, number and price here is made up.
// Run from the repository root: node integrations/rera-inspector/fixture/generate.mjs
import { PGlite } from '@electric-sql/pglite';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const dir = new URL('.', import.meta.url);
const db = new PGlite();

// Only the columns the views read; the real tables are in rerarating/sql.
await db.exec(`
create table projects (project_id int primary key, registration_no text, name text, promoter_name text, location text,
  district text, pincode text, locality text, detail_url text, rera_registration_date date);
create table project_details (project_id int, api_name text, ok boolean default true, payload jsonb, fetched_at timestamptz default now());
create table project_enrichment (project_id int, user_profile_id int, enriched_at timestamptz);
create table project_group_catalog (slug text, display_name text);
create table project_group_member (project_id int, group_slug text);
create table promoter_brand_catalog (slug text, display_name text);
create table promoter_brand (user_profile_id bigint, brand_slug text);
create table project_brand (project_id int, brand_slug text);
create table project_score (project_id int, possession_date date, original_completion date, revision_count int,
  is_lapsed boolean, is_complete boolean);
create table project_sales_velocity (project_id int, total_units int, sold_units int, unsold_units int);
create table project_geo (project_id int, lat float8, lng float8, source text, confidence text, corroboration_m int);
create table pin_audit (project_id int, verdict text, verified_lat float8, verified_lng float8);
create table project_progress (project_id int, total_stages int, tracked_stages int, completed_stages int, avg_pct int,
  furthest_stage text, furthest_pct int, stages jsonb, as_of timestamptz);
create table project_price_stats (project_id int, quarter date, n int, median_rate_psf numeric, p25_rate_psf numeric,
  p75_rate_psf numeric, median_consideration numeric);
create table locality_price_index (scope_kind text, scope_key text, quarter date, n_projects int, n_sales int, median_rate_psf numeric);
`);
await db.exec(readFileSync(new URL('../extract_v1.sql', dir), 'utf8'));

const NODES = {
  kharghar: { locality: 'Kharghar', taluka: 'Panvel', district: 'Raigarh', pincode: '410210', lat: 19.0473, lng: 73.0699, rate: 11000 },
  ulwe: { locality: 'Ulwe', taluka: 'Panvel', district: 'Raigarh', pincode: '410206', lat: 18.9752, lng: 73.0253, rate: 8500 },
  nerul: { locality: 'Nerul', taluka: 'Thane', district: 'Thane', pincode: '400706', lat: 19.033, lng: 73.0183, rate: 14500 },
};

// key, name, node, brand, phases. Phase: units (0 = plots), due, then edge-case flags.
const PROJECTS = [
  ['sample-amberfield', 'Sample Amberfield', 'kharghar', 'demo', [{ units: 120, due: '2027-12-31', rev: ['2026-12-31'] }, { units: 80, due: '2028-06-30' }]],
  ['sample-bluegate', 'Sample Bluegate', 'kharghar', 'demo', [{ units: 64, due: '2028-03-31' }]],
  ['sample-cloudline', 'Sample Cloudline', 'kharghar', null, [{ units: 200, due: '2027-06-30', rev: ['2025-06-30', '2026-06-30'] }]],
  ['sample-dewcrest', 'Sample Dewcrest', 'kharghar', null, [{ units: 12, due: '2027-09-30' }]], // under 20 units
  ['sample-emberpark', 'Sample Emberpark', 'ulwe', 'mock', [{ units: 96, due: '2027-03-31' }, { units: 96, due: '2028-03-31' }, { units: 48, due: '2029-03-31' }]],
  ['sample-fernway', 'Sample Fernway', 'ulwe', 'mock', [{ units: 56, due: '2024-12-31', lapsed: true }]],
  ['sample-glasshill', 'Sample Glasshill', 'ulwe', null, [{ units: 72, due: '2026-03-31', completed: true }]],
  ['sample-harbourview', 'Sample Harbourview', 'ulwe', null, [{ units: 88, due: '2028-12-31', centroid: true }]], // position not checked
  ['sample-ivorycourt', 'Sample Ivorycourt', 'nerul', 'demo', [{ units: 44, due: '2027-12-31' }, { units: 44, due: '2028-12-31' }]],
  ['sample-juniper', 'Sample Juniper', 'nerul', null, [{ units: 36, due: '2019-06-30', completed: true, byDocument: true }]], // long complete
  ['sample-kitestone', 'Sample Kitestone Plots', 'nerul', null, [{ units: 30, due: '2027-12-31', type: 'Plotted Development' }]],
  ['sample-lotusbay', 'Sample Lotusbay Arcade', 'nerul', null, [{ units: 40, due: '2027-12-31', type: 'Commercial' }]],
  // As in a copy of the database without the filings: no type, status, towers or unit mix, only materialised facts.
  ['sample-mistvale', 'Sample Mistvale', 'ulwe', null, [{ units: 60, due: '2028-06-30', bare: true }]],
  // As most older filings are: the type is "Others", and every unit count is 0 because the unit list was never filed.
  ['sample-northlea', 'Sample Northlea', 'nerul', null, [{ units: 0, due: '2028-06-30', type: 'Others' }]],
  // "Others" again, with the unit list filed: 40 homes and 10 shops, all of a type called "Other".
  ['sample-orchidrow', 'Sample Orchidrow', 'nerul', null, [{ units: 50, shops: 10, due: '2028-06-30', type: 'Others' }]],
];

const ins = (table, row) => {
  const cols = Object.keys(row);
  return db.query(`insert into ${table} (${cols}) values (${cols.map((_, i) => `$${i + 1}`)})`, Object.values(row));
};
const detail = (project_id, api_name, payload) => ins('project_details', { project_id, api_name, payload: JSON.stringify(payload) });

await ins('promoter_brand_catalog', { slug: 'demo', display_name: 'Demo Homes' });
await ins('promoter_brand_catalog', { slug: 'mock', display_name: 'Mockwell Group' });

let id = 0;
for (const [key, name, nodeKey, brand, phases] of PROJECTS) {
  const node = NODES[nodeKey];
  if (phases.length > 1) await ins('project_group_catalog', { slug: key, display_name: name });
  for (const [i, ph] of phases.entries()) {
    id += 1;
    // MahaRERA also issues 15-character numbers starting PR, PM, PC and PP.
    const reg = ph.bare ? `PR999${String(id).padStart(10, '0')}` : `P999${String(id).padStart(8, '0')}`;
    const type = ph.type ?? 'Residential';
    const commercial = type === 'Commercial';
    await ins('projects', {
      project_id: id, registration_no: reg, name: phases.length > 1 ? `${name} Phase ${i + 1}` : name,
      promoter_name: `${name} Phase ${i + 1} Example LLP`, location: node.taluka, district: node.district,
      pincode: node.pincode, locality: node.locality, detail_url: 'https://example.invalid/maharera',
      rera_registration_date: ph.bare || type === 'Others' ? null : `${2018 + (id % 6)}-04-15`,
    });
    await ins('project_enrichment', { project_id: id, user_profile_id: id, enriched_at: '2026-12-20T02:00:00Z' });
    if (phases.length > 1) await ins('project_group_member', { project_id: id, group_slug: key });
    if (brand) await ins('project_brand', { project_id: id, brand_slug: brand });
    await ins('project_geo', {
      project_id: id, lat: node.lat + (id % 7) * 0.0008, lng: node.lng + (id % 5) * 0.0008,
      source: ph.centroid ? 'pinloc-centroid' : id % 3 ? 'geotag' : 'places',
      confidence: ph.centroid ? 'low' : id % 3 ? 'high' : 'medium', corroboration_m: ph.centroid ? null : 40 + id,
    });
    if (ph.bare) {
      await ins('project_score', { project_id: id, possession_date: ph.due, original_completion: null, revision_count: 0, is_lapsed: false, is_complete: false });
      await ins('project_sales_velocity', { project_id: id, total_units: ph.units, sold_units: 25, unsold_units: ph.units - 25 });
      continue;
    }
    await detail(id, 'getProjectAndAssociatedPromoterDetails', { projectDetails: { projectGeneralDetails: {
      projectTypeName: type, projectProposeComplitionDate: ph.due, projectStatusName: 'Certificate Signed' } } });
    await detail(id, 'getProjectGeneralDetailsByProjectId', { isProjectLapsed: ph.lapsed ? 1 : 0, reraRegistrationDate: `${2018 + (id % 6)}-04-15` });
    await detail(id, 'getProjectCurrentStatus', { coreStatus: { statusName: ph.completed && !ph.byDocument ? 'Completed' : ph.lapsed ? 'Lapsed' : 'Active' } });
    if (ph.byDocument) {
      // finished on the filed certificate alone; the part certificate beside it must not count
      await detail(id, 'getUploadedDocuments', [{ documentFileName: 'Part OC.pdf' }, { documentName: 'Occupancy Certificate', documentFileName: 'sample.pdf' }]);
    }
    if (ph.rev) {
      await detail(id, 'getProjectPreviousExtensionDetails', ph.rev.map((original, n) => ({
        projectExtensionId: n + 1, projectExtensionApplicationNo: `EXT-FIXTURE-${id}-${n + 1}`,
        originalProjectProposeCompletionDate: ph.rev[0], projectProposeRevisedCompletionDate: ph.rev[n + 1] ?? ph.due })));
    }

    const towers = ph.units > 80 ? 2 : 1;
    const floors = 7 + (id % 4) * 5;
    await detail(id, 'getBuildingWingUnitSummary', Array.from({ length: towers }, (_, t) => ({
      advertisedBuildingNameNumber: `Wing ${'AB'[t]}`, noOfBuildingWingFloorProposed: floors,
      noOfBuildingWingFloorSanctioned: floors - (id % 2), totalUnitCount: ph.units / towers,
      residentialUnitCount: commercial ? 0 : (ph.units - (ph.shops ?? 0)) / towers,
      nonResidentialUnitCount: commercial ? ph.units / towers : (ph.shops ?? 0) / towers })));

    const soldShare = ph.completed ? 0.95 : 0.3 + (id % 5) * 0.1;
    await detail(id, 'getProjectBuildingWingsFloorUnit', Array.from({ length: ph.units }, (_, n) => ({
      isResidential: commercial || n < (ph.shops ?? 0) ? 'Non-Residential' : 'Residential',
      unitTypeName: commercial ? 'Shop' : type === 'Others' ? 'Other' : type === 'Plotted Development' ? 'Plot' : ['1 BHK', '2 BHK', '3 BHK'][n % 3],
      unitCarpetAreaSqmts: commercial ? 22 + (n % 5) : [38, 58, 84][n % 3] + (n % 4),
      unitSellStatusName: n < ph.units * soldShare ? 'Sold' : 'Unsold' })));

    if (!ph.completed && !ph.lapsed) {
      const pct = 20 + (id % 6) * 10;
      await ins('project_progress', { project_id: id, total_stages: 4, tracked_stages: 3, completed_stages: 2,
        avg_pct: Math.round((200 + pct) / 3), furthest_stage: 'Super structure', furthest_pct: pct,
        stages: JSON.stringify([{ id: 1, name: 'Excavation', pct: 100 }, { id: 3, name: 'Plinth', pct: 100 },
          { id: 5, name: 'Super structure', pct }, { id: 9, name: 'Lifts', pct: null }]), as_of: '2026-12-20T02:00:00Z' });
    }
    // Some registrations have no registered prices, as in the real data.
    if (id % 4 !== 0 && type === 'Residential') {
      for (const [n, quarter] of ['2025-10-01', '2026-01-01', '2026-04-01', '2026-07-01'].entries()) {
        const psf = node.rate + n * 150 + (id % 3) * 100;
        await ins('project_price_stats', { project_id: id, quarter, n: 3 + ((id + n) % 6), median_rate_psf: psf,
          p25_rate_psf: psf - 500, p75_rate_psf: psf + 600, median_consideration: psf * 640 });
      }
    }
  }
}
for (const node of Object.values(NODES)) {
  await ins('locality_price_index', { scope_kind: 'pincode', scope_key: node.pincode, quarter: '2026-07-01', n_projects: 4, n_sales: 25, median_rate_psf: node.rate + 450 });
}

const FILES = {
  phases: 'registration_no', buildings: 'registration_no, building_name', unit_mix: 'registration_no, unit_type, is_residential',
  possession_revisions: 'registration_no, seq', progress: 'registration_no', prices: 'registration_no, quarter',
  locality_prices: 'scope_kind, scope_key, quarter',
};
const manifest = { extract: 'navispaces_extract', version: 1, generated_at: '2026-12-23T00:00:00Z', synthetic: true, files: [] };
for (const [file, order] of Object.entries(FILES)) {
  // row_to_json inside Postgres, so dates and numbers are written as psql would write them.
  const { rows } = await db.query(`select row_to_json(t)::text as j from navispaces_extract_v1_${file} t order by ${order}`);
  const body = rows.map((r) => r.j + '\n').join('');
  writeFileSync(new URL(`${file}.ndjson`, dir), body);
  manifest.files.push({ name: `${file}.ndjson`, rows: rows.length, sha256: createHash('sha256').update(body).digest('hex') });
}
writeFileSync(new URL('manifest.json', dir), JSON.stringify(manifest, null, 2) + '\n');
console.log(manifest.files.map((f) => `${f.name} ${f.rows}`).join('\n'));
