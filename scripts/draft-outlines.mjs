// Draws a first outline for each area that OpenStreetMap has none for, and writes it to data/node-boundaries.json.
//
//   node scripts/draft-outlines.mjs
//
// A draft is only a start for staff to correct: the ground nearer to this area's centre than to any other's, within
// RADIUS_KM of it, and inside the municipal or taluka limit the centre is in. It follows no road, creek or sector, so
// it is stored as a draft with the source "draft-voronoi", which counts for nothing until somebody confirms it.
//
// The limits come from OpenStreetMap through Overpass (ODbL). The answer is kept in .data/osm-cache/, so running this
// again asks nothing. An outline from OpenStreetMap itself, when there is one, is left alone.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const RADIUS_KM = 3.5; // at most 38 sq km, under the 60 that lib/admin/geojson.ts allows
const MAX_POINTS = 39;

// In this order: Navi Mumbai's corporation, then the Uran and Panvel talukas. They meet and do not overlap.
const LIMITS = [13180880, 10353549, 10353552];

// Where the file's centre is a stand-in (a station, a police station), or is not in the middle of the area.
// "osm": the middle of these OpenStreetMap place nodes. "register": the middle position of the registrations filed
// under that village in RERA Inspector's extract of 23 Dec 2026, pincode centres left out.
const CENTRES = {
  nerul: [19.03706, 73.0179, "osm: Nerul West and Nerul East"],
  seawoods: [19.019, 73.01886, "osm: Seawoods West and Seawoods East"],
  "cbd-belapur": [19.01945, 73.03996, "osm: Belapur West and Belapur East"],
  "kopar-khairane": [19.10188, 73.00409, "osm: Kopar Khairne"],
  kamothe: [19.016, 73.0961, "register: 45 positions"],
  roadpali: [19.0378, 73.0981, "register: 7 positions"],
  karanjade: [18.9797, 73.1034, "register: 99 positions"],
  "pushpak-nagar": [18.9708, 73.0731, "register: 17 positions"],
  // OpenStreetMap's node is east of the railway, beside New Panvel's.
  panvel: [18.9915, 73.1085, "register: 143 positions"],
};

const file = new URL("../data/node-boundaries.json", import.meta.url);
const cache = new URL("../.data/osm-cache/", import.meta.url);

async function limits() {
  const kept = new URL("limits.json", cache);
  if (!existsSync(kept)) {
    const data = `[out:json][timeout:120];relation(id:${LIMITS.join(",")});out geom;`;
    for (let i = 1; ; i++) {
      const res = await fetch("https://overpass-api.de/api/interpreter", {
        method: "POST", body: new URLSearchParams({ data }), signal: AbortSignal.timeout(180_000),
        headers: { "user-agent": "node-boundary-fetch/1.0 (one-off script)" },
      });
      const text = await res.text();
      if (res.ok && text.startsWith("{")) {
        mkdirSync(cache, { recursive: true });
        writeFileSync(kept, text);
        break;
      }
      if (i === 6) throw new Error(`Overpass answered ${res.status}`);
      await new Promise((done) => setTimeout(done, 30_000 * i)); // it is a shared, free service
    }
  }
  const { elements } = JSON.parse(readFileSync(kept, "utf8"));
  return LIMITS.map((id) => elements.find((e) => e.id === id));
}

// Everything below works in km east and north of one point, where lines are straight and distances are true enough.
const ORIGIN = { lat: 19, lon: 73.05 };
const KX = 111.32 * Math.cos((ORIGIN.lat * Math.PI) / 180), KY = 110.6;
const toKm = (lat, lon) => [(lon - ORIGIN.lon) * KX, (lat - ORIGIN.lat) * KY];
const toLonLat = ([x, y]) => [Number((ORIGIN.lon + x / KX).toFixed(5)), Number((ORIGIN.lat + y / KY).toFixed(5))];

/** Drops points nearer than `by` km to the line through their neighbours (Douglas-Peucker). The ends stay. */
function simplify(line, by) {
  if (line.length < 3) return line;
  const [a, b] = [line[0], line[line.length - 1]];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  let worst = 0, at = 0;
  for (let i = 1; i < line.length - 1; i++) {
    const p = line[i];
    const off = len ? Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / len : Math.hypot(p[0] - a[0], p[1] - a[1]);
    if (off > worst) [worst, at] = [off, i];
  }
  if (worst <= by) return [a, b];
  return [...simplify(line.slice(0, at + 1), by).slice(0, -1), ...simplify(line.slice(at), by)];
}

/** The relation's outer ring. Each way is simplified alone, so two limits that share a way still meet exactly. */
function outerRing(relation, by) {
  const ways = relation.members.filter((m) => m.type === "way" && m.role !== "inner").map((m) => simplify(m.geometry.map((p) => toKm(p.lat, p.lon)), by));
  const same = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-6;
  const rings = [];
  while (ways.length) {
    let ring = ways.shift();
    while (!same(ring[0], ring.at(-1))) {
      const i = ways.findIndex((w) => same(w[0], ring.at(-1)) || same(w.at(-1), ring.at(-1)));
      if (i < 0) break;
      const [next] = ways.splice(i, 1);
      ring = [...ring, ...(same(next[0], ring.at(-1)) ? next : next.reverse()).slice(1)];
    }
    if (same(ring[0], ring.at(-1))) rings.push(ring.slice(0, -1));
  }
  if (!rings.length) throw new Error(`Relation ${relation.id} has no closed outline`);
  return rings.sort((a, b) => Math.abs(area(b)) - Math.abs(area(a)))[0];
}

const area = (r) => r.reduce((s, p, i) => { const n = r[(i + 1) % r.length]; return s + p[0] * n[1] - n[0] * p[1]; }, 0) / 2;

function inside(p, ring) {
  let yes = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, b] = [ring[i], ring[j]];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) yes = !yes;
  }
  return yes;
}

/** The part of `ring` where nx*x + ny*y <= d (Sutherland-Hodgman). */
function clip(ring, [nx, ny, d]) {
  const over = (p) => nx * p[0] + ny * p[1] - d;
  return ring.flatMap((p, i) => {
    const q = ring[(i + 1) % ring.length];
    const [a, b] = [over(p), over(q)];
    const cut = a * b < 0 ? [[p[0] + ((q[0] - p[0]) * a) / (a - b), p[1] + ((q[1] - p[1]) * a) / (a - b)]] : [];
    return a <= 0 ? [p, ...cut] : cut;
  });
}

/**
 * Clipping a winding limit can leave pieces joined by a line of no width along the cut. Splits a ring wherever it
 * comes back to a line it has already run along, and keeps the piece that holds the centre.
 */
function pieceWith(centre, ring) {
  const near = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-6;
  const onSide = (p, a, b) => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-6) return false;
    const t = ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / (len * len);
    return t > 1e-6 && t < 1 - 1e-6 && Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / len < 1e-6;
  };
  // Every point that lies on another side becomes a point of that side too, so pieces meet only at points.
  const full = ring.flatMap((a, i) => {
    const b = ring[(i + 1) % ring.length];
    const on = ring.filter((p) => onSide(p, a, b)).sort((p, q) => Math.hypot(p[0] - a[0], p[1] - a[1]) - Math.hypot(q[0] - a[0], q[1] - a[1]));
    return [a, ...on];
  }).filter((p, i, all) => !near(p, all[(i + 1) % all.length]));
  const pieces = [];
  const stack = [];
  for (const p of full) {
    const back = stack.findIndex((s) => near(s, p));
    if (back >= 0) pieces.push(stack.splice(back)); // p itself goes back on below
    stack.push(p);
  }
  pieces.push(stack);
  const real = pieces.filter((r) => r.length > 2 && Math.abs(area(r)) > 1e-4);
  return real.find((r) => inside(centre, r)) ?? null;
}

/** Without points that lie on the line between their neighbours. */
const tidy = (r) => r.filter((p, i) => {
  const [a, b] = [r[(i + r.length - 1) % r.length], r[(i + 1) % r.length]];
  return Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) > 1e-6;
});

const before = JSON.parse(readFileSync(file, "utf8"));
const relations = await limits();
const seeds = before.nodes.map((n) => {
  const [lat, lon, from] = CENTRES[n.slug] ?? [n.lat, n.lon, "the centre in this file"];
  return { slug: n.slug, at: toKm(lat, lon), from };
});

const nodes = before.nodes.map((n) => {
  if (n.boundary && n.boundary_source !== "draft-voronoi") return n;
  const me = seeds.find((s) => s.slug === n.slug);
  for (let by = 0.05; by < 1; by *= 1.4) {
    const i = relations.findIndex((r) => inside(me.at, outerRing(r, by)));
    if (i < 0) throw new Error(`${n.name}: its centre is in none of the limits`);
    let ring = outerRing(relations[i], by);
    for (const o of seeds) {
      if (o === me) continue;
      const [nx, ny] = [o.at[0] - me.at[0], o.at[1] - me.at[1]];
      ring = clip(ring, [nx, ny, (nx * (o.at[0] + me.at[0]) + ny * (o.at[1] + me.at[1])) / 2]);
    }
    for (let k = 0; k < 16; k++) {
      const [nx, ny] = [Math.cos((k * Math.PI) / 8), Math.sin((k * Math.PI) / 8)];
      ring = clip(ring, [nx, ny, nx * me.at[0] + ny * me.at[1] + RADIUS_KM * Math.cos(Math.PI / 16)]);
    }
    const piece = pieceWith(me.at, ring);
    if (!piece) continue;
    const corners = tidy(piece);
    // An outline needs four points to be saved, so a triangle gets one more, half way along its first side.
    if (corners.length === 3) corners.splice(1, 0, [(corners[0][0] + corners[1][0]) / 2, (corners[0][1] + corners[1][1]) / 2]);
    const points = corners.map(toLonLat);
    if (points.length > MAX_POINTS) continue;
    console.log(`${n.name}: ${Math.abs(area(piece)).toFixed(1)} km2, ${points.length} points, inside ${relations[i].tags.name}, centre from ${me.from}`);
    return { ...n, boundary: { type: "Polygon", coordinates: [[...points, points[0]]] }, boundary_source: "draft-voronoi", drawn_from: me.from };
  }
  throw new Error(`${n.name}: no outline of ${MAX_POINTS} points or fewer`);
});

writeFileSync(file, `${JSON.stringify({
  ...before,
  drafts: "boundary_source draft-voronoi: drawn by scripts/draft-outlines.mjs from area centres, inside municipal and taluka limits from OpenStreetMap (relations "
    + `${LIMITS.join(", ")}). Not real outlines. They count for nothing until confirmed in admin.`,
  nodes,
}, null, 1)}\n`);
