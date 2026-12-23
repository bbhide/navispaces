// Asks OpenStreetMap for the outline of each node and writes data/node-boundaries.json.
//
//   node scripts/fetch-node-boundaries.mjs            every node
//   node scripts/fetch-node-boundaries.mjs ulwe       only these; the rest of the file is kept
//
// Nominatim's rules: one request a second, a client name, and credit to OpenStreetMap (ODbL). Where OpenStreetMap
// has no outline the file holds the centre, and scripts/draft-outlines.mjs draws a rough one. The import loads what is
// here as a draft. Only a person who has looked at it on a map can confirm it, in admin.
import { readFileSync, writeFileSync } from "node:fs";

// [slug, name, order on the site, what to ask for, the box it must fall in: west, north, east, south]
const THANE = [72.95, 19.2, 73.06, 18.98];
const PANVEL = [72.9, 19.12, 73.25, 18.8];
const NODES = [
  ["airoli", "Airoli", 10, "Airoli, Navi Mumbai", THANE],
  ["ghansoli", "Ghansoli", 11, "Ghansoli, Navi Mumbai", THANE],
  ["kopar-khairane", "Kopar Khairane", 12, "Kopar Khairane, Navi Mumbai", THANE],
  ["vashi", "Vashi", 13, "Vashi, Navi Mumbai", THANE],
  ["sanpada", "Sanpada", 14, "Sanpada, Navi Mumbai", THANE],
  ["juinagar", "Juinagar", 15, "Juinagar, Navi Mumbai", THANE],
  ["nerul", "Nerul", 16, "Nerul, Navi Mumbai", THANE],
  ["seawoods", "Seawoods", 17, "Seawoods, Navi Mumbai", THANE],
  ["cbd-belapur", "CBD Belapur", 18, "CBD Belapur, Navi Mumbai", THANE],
  ["kharghar", "Kharghar", 2, "Kharghar, Panvel", PANVEL],
  ["kamothe", "Kamothe", 20, "Kamothe, Panvel", PANVEL],
  ["kalamboli", "Kalamboli", 21, "Kalamboli, Panvel", PANVEL],
  ["panvel", "Panvel", 1, "Panvel, Raigad", PANVEL],
  ["new-panvel", "New Panvel", 22, "New Panvel, Panvel", PANVEL],
  ["taloja", "Taloja", 23, "Taloja, Panvel", PANVEL],
  ["roadpali", "Roadpali", 24, "Roadpali, Panvel", PANVEL],
  ["karanjade", "Karanjade", 25, "Karanjade, Panvel", PANVEL],
  ["ulwe", "Ulwe", 3, "Ulwe, Panvel", PANVEL],
  ["dronagiri", "Dronagiri", 26, "Dronagiri, Uran", PANVEL],
  // Not in the plan. Hundreds of registrations are filed under Pushpak Nagar's villages, and 58 under Uran.
  ["pushpak-nagar", "Pushpak Nagar", 27, "Pushpak Nagar, Panvel", PANVEL],
  ["uran", "Uran", 28, "Uran, Raigad", PANVEL],
];

// Where OpenStreetMap has no such area at all, the map starts at something inside it, or failing that beside it.
// Marked `approximate`: confirming an outline in admin replaces it with the outline's own centre.
const START_AT = {
  nerul: ["Nerul", "railway=station"],
  seawoods: ["Seawoods", "railway=station"],
  "cbd-belapur": ["CBD Belapur", "railway=station"],
  kamothe: ["Kamothe Police Station", "amenity=police"],
  roadpali: ["Roadpali Sector 16", "amenity=fire_station"],
  dronagiri: ["Dronagiri", "railway=station"],
  "pushpak-nagar": ["Dapoli", "place=neighbourhood"],
  karanjade: ["Panvel", "railway=station"],
};

const file = new URL("../data/node-boundaries.json", import.meta.url);
const only = process.argv.slice(2);
let before = { nodes: [] };
try {
  before = JSON.parse(readFileSync(file, "utf8"));
} catch { /* the first run */ }

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
/** Places an area can be. A station, road or shop of the same name is not the area. */
const AREA = { boundary: true, place: true };
/** A taluka or city outline is far larger than the town of the same name, so its name alone proves nothing. */
const TOO_WIDE_KM2 = 60;

function areaKm2(g) {
  const ring = (r) => {
    let sum = 0;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) sum += r[j][0] * r[i][1] - r[i][0] * r[j][1];
    return (Math.abs(sum) / 2) * 111.32 * 111.32 * Math.cos((19 * Math.PI) / 180);
  };
  const polygons = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
  return polygons.reduce((n, [outline, ...holes]) => n + ring(outline) - holes.reduce((h, r) => h + ring(r), 0), 0);
}

async function ask(query, box, kind) {
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.search = new URLSearchParams({
    q: query, format: "jsonv2", polygon_geojson: "1", polygon_threshold: "0.0001", limit: "10", countrycodes: "in", "accept-language": "en",
    viewbox: box.join(","), bounded: "1",
  }).toString();
  const res = await fetch(url, { headers: { "user-agent": "node-boundary-fetch/1.0 (one-off script)" }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`OpenStreetMap answered ${res.status} for "${query}"`);
  return (await res.json()).filter((r) => (kind ? `${r.category}=${r.type}` === kind : AREA[r.category]));
}

const nodes = [];
for (const [slug, name, sort, query, box] of NODES) {
  const old = before.nodes.find((n) => n.slug === slug);
  if (only.length && !only.includes(slug)) {
    if (old) nodes.push(old);
    continue;
  }
  let found = await ask(query, box);
  await wait(1100);
  if (!found.length) {
    found = await ask(name, box);
    await wait(1100);
  }
  const approximate = !found.length && slug in START_AT;
  if (approximate) {
    // The shape of a station or a building is not the shape of the area.
    found = (await ask(START_AT[slug][0], box, START_AT[slug][1])).map((r) => ({ ...r, geojson: null }));
    await wait(1100);
  }
  const outlines = found.filter((r) => /Polygon$/.test(r.geojson?.type));
  const fits = outlines.find((r) => areaKm2(r.geojson) <= TOO_WIDE_KM2);
  const centre = fits ?? found.find((r) => r.category === "place") ?? found[0];
  if (!centre) {
    console.log(`${name}: not found${old ? ", kept what the file had" : ""}`);
    if (old) nodes.push(old);
    continue;
  }
  nodes.push({
    slug, name, sort, lat: Number(centre.lat), lon: Number(centre.lon), approximate,
    osm: `${centre.osm_type}/${centre.osm_id}`, osm_kind: `${centre.category}=${centre.type}`, osm_name: centre.display_name,
    // A drawn draft (scripts/draft-outlines.mjs) stays until OpenStreetMap has the real thing.
    ...(fits ? { boundary: fits.geojson, boundary_source: "osm" }
      : old?.boundary_source === "draft-voronoi" ? { boundary: old.boundary, boundary_source: old.boundary_source, drawn_from: old.drawn_from } : { boundary: null }),
  });
  const wide = !fits && outlines.map((r) => `${r.osm_type}/${r.osm_id} ${Math.round(areaKm2(r.geojson))} km2`).join(", ");
  console.log(`${name}: ${fits ? `outline, ${areaKm2(fits.geojson).toFixed(1)} km2` : `${approximate ? "no such area, starts at" : "centre only"}${wide ? ` (too wide: ${wide})` : ""}`}  ${centre.category}=${centre.type}  ${centre.display_name}`);
}

writeFileSync(file, `${JSON.stringify({
  source: "OpenStreetMap, through Nominatim",
  licence: "Open Database Licence (ODbL) 1.0, https://opendatacommons.org/licenses/odbl/",
  attribution: "© OpenStreetMap contributors",
  fetched_on: new Date().toISOString().slice(0, 10),
  drafts: before.drafts,
  nodes,
}, null, 1)}\n`);
