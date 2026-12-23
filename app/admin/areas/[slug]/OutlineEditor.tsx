"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import type { GeoJSONSource, Map as MlMap, MapMouseEvent, MapTouchEvent } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { AreaSaved, Dot } from "@/lib/admin/areas";
import { addPoint, areaKm2, editable, outlineOf, overlaps, OverLimit, readBoundary } from "@/lib/admin/geojson";
import { inBoundary } from "@/lib/geo";
import { createMap } from "@/lib/mapkit";
import type { Boundary } from "@/lib/types";
import { useSave } from "../../_ui/SaveForm";

interface Props {
  url: string;
  slug: string;
  name: string;
  boundary: Boundary | null;
  confirmed: boolean;
  centre: { lat: number; lon: number };
  dots: Dot[];
  /** Projects filed under this area with no point to draw. */
  unplaced: number;
  /** The other areas' confirmed outlines. */
  others: { name: string; boundary: Boundary }[];
}

/** Either points put on the map by hand, or a shape from a file or text, which is shown but not dragged. */
type Work = { points: number[][] } | { text: string };

const features = (list: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: "FeatureCollection", features: list });
const point = (coordinates: number[], properties: GeoJSON.GeoJsonProperties = {}): GeoJSON.Feature => ({ type: "Feature", properties, geometry: { type: "Point", coordinates } });
const round = (p: { lng: number; lat: number }) => [Number(p.lng.toFixed(6)), Number(p.lat.toFixed(6))];
const count = (n: number) => n.toLocaleString("en-IN");
const start = (b: Boundary | null): Work => {
  const points = editable(b);
  return points ? { points } : b ? { text: JSON.stringify(b) } : { points: [] };
};

/**
 * What the work amounts to: a shape that may be saved, or what is wrong with it. `km2` is its size, also while three
 * points are down or when it is too large to save.
 */
function check(work: Work): { shape: Boundary | null; error: string; km2: number | null; over: boolean } {
  const none = { shape: null, error: "", km2: null, over: false };
  if ("points" in work && work.points.length < 4) return work.points.length === 3 ? { ...none, km2: areaKm2(outlineOf(work.points)) } : none;
  if ("text" in work && !work.text.trim()) return none;
  try {
    const shape = readBoundary("text" in work ? work.text : JSON.stringify(outlineOf(work.points)));
    return { ...none, shape, km2: areaKm2(shape) };
  } catch (e) {
    const over = e instanceof OverLimit;
    return { ...none, error: (e as Error).message, km2: over ? e.km2 : null, over };
  }
}

/** Rounded up when too large, so that it never reads as being at the limit. */
const about = (km2: number, over: boolean) => `About ${over ? Math.ceil(km2) : km2 < 10 ? km2.toFixed(1) : Math.round(km2)} sq km.`;

/** Which side of the drawn outline is within a few pixels of the click. */
function sideNear(map: MlMap, points: number[][], at: { x: number; y: number }): number | null {
  if (points.length < 3) return null;
  const px = points.map((p) => map.project(p as [number, number]));
  for (let i = 0; i < px.length; i++) {
    const a = px[i], b = px[(i + 1) % px.length];
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const t = Math.max(0, Math.min(1, ((at.x - a.x) * dx + (at.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    if (Math.hypot(at.x - a.x - t * dx, at.y - a.y - t * dy) < 9) return i;
  }
  return null;
}

/** An area's outline, drawn on a map of the imported positions, so staff see what it takes in before they save it. */
export function OutlineEditor({ url, slug, name, boundary, confirmed, centre, dots, unplaced, others }: Props) {
  const { save, busy, said } = useSave();
  const [work, setWork] = useState<Work>(() => start(boundary));
  const [past, setPast] = useState<Work[]>([]);
  const [drag, setDrag] = useState<number[][] | null>(null);
  const [ready, setReady] = useState(false);
  const [saved, setSaved] = useState<AreaSaved | null>(null);
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<MlMap | null>(null);

  const shown = useMemo<Work>(() => (drag ? { points: drag } : work), [drag, work]);
  const { shape, error, km2, over } = useMemo(() => check(shown), [shown]);
  const inside = useMemo(() => {
    const n = { u: 0, x: 0, c: 0, here: 0, hereOut: 0 };
    for (const d of dots) {
      const isIn = shape !== null && inBoundary(d, shape);
      if (isIn) n[d.kind]++;
      if (d.here) n[isIn ? "here" : "hereOut"]++;
    }
    return n;
  }, [dots, shape]);
  const crossing = useMemo(() => (shape ? others.filter((o) => overlaps(shape, o.boundary)).map((o) => o.name) : []), [others, shape]);

  function change(next: Work) {
    setPast((p) => [...p.slice(-99), work]);
    setWork(next);
    setSaved(null);
  }
  function undo() {
    if (!past.length) return;
    setWork(past[past.length - 1]);
    setPast(past.slice(0, -1));
    setSaved(null);
  }
  // The map's handlers are set once, so they reach the present state through this.
  const now = useRef({ work, change });
  useEffect(() => { now.current = { work, change }; });

  useEffect(() => {
    let dead = false;
    (async () => {
      const { map: made } = await createMap(el.current!, { center: [centre.lon, centre.lat], zoom: 12, doubleClickZoom: false });
      if (dead) return made.remove();
      map.current = made;
      made.on("load", () => {
        made.addSource("others", { type: "geojson", data: features(others.map((o) => ({ type: "Feature", properties: {}, geometry: o.boundary }))) });
        made.addLayer({ id: "others", type: "line", source: "others", paint: { "line-color": "#1c7c74", "line-width": 2, "line-dasharray": [3, 2] } });
        made.addSource("area", { type: "geojson", data: features([]) });
        made.addLayer({ id: "area-fill", type: "fill", source: "area", filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": "#f4c430", "fill-opacity": 0.3 } });
        made.addSource("dots", { type: "geojson", data: features(dots.map((d) => point([d.lon, d.lat], { kind: d.kind, here: d.here }))) });
        made.addLayer({
          id: "dots", type: "circle", source: "dots",
          paint: {
            "circle-radius": ["case", ["get", "here"], 5, 3.5],
            "circle-opacity": ["case", ["get", "here"], 0.95, 0.55],
            "circle-color": ["match", ["get", "kind"], "u", "#1c7c74", "x", "#c8372d", "#10261f"],
            "circle-stroke-color": "#fff", "circle-stroke-width": 1,
          },
        });
        made.addLayer({ id: "area-line", type: "line", source: "area", paint: { "line-color": "#10261f", "line-width": 2.5 } });
        made.addSource("corners", { type: "geojson", data: features([]) });
        made.addLayer({ id: "corners", type: "circle", source: "corners", paint: { "circle-radius": 7, "circle-color": "#f4c430", "circle-stroke-color": "#10261f", "circle-stroke-width": 2 } });

        const cornerAt = (p: { x: number; y: number }): number | null => {
          const [hit] = made.queryRenderedFeatures([[p.x - 4, p.y - 4], [p.x + 4, p.y + 4]], { layers: ["corners"] });
          return hit ? Number(hit.properties.i) : null;
        };
        made.on("click", (e) => {
          const { work: w, change: put } = now.current;
          if (!("points" in w)) return;
          const corner = cornerAt(e.point);
          put({ points: corner === null ? addPoint(w.points, round(e.lngLat), sideNear(made, w.points, e.point)) : w.points.filter((_, i) => i !== corner) });
        });
        const grab = (e: MapMouseEvent | MapTouchEvent, move: "mousemove" | "touchmove", end: "mouseup" | "touchend") => {
          const { work: w } = now.current;
          const corner = "points" in w ? cornerAt(e.point) : null;
          if (corner === null || !("points" in w)) return;
          e.preventDefault(); // the map must not pan under it
          let next: number[][] | null = null;
          const onMove = (m: MapMouseEvent | MapTouchEvent) => {
            // A hand that shakes a little is still a click, which removes the point.
            if (!next && Math.hypot(m.point.x - e.point.x, m.point.y - e.point.y) <= 3) return;
            next = w.points.map((p, i) => (i === corner ? round(m.lngLat) : p));
            setDrag(next);
          };
          made.on(move, onMove);
          made.once(end, () => {
            made.off(move, onMove);
            setDrag(null);
            if (next) now.current.change({ points: next });
          });
        };
        made.on("mousedown", (e) => { if (e.originalEvent.button === 0) grab(e, "mousemove", "mouseup"); });
        made.on("touchstart", (e) => { if (e.points.length === 1) grab(e, "touchmove", "touchend"); });
        made.on("mousemove", "corners", () => { made.getCanvas().style.cursor = "move"; });
        made.on("mouseleave", "corners", () => { made.getCanvas().style.cursor = ""; });
        setReady(true);
      });
    })().catch(() => {}); // pasting works without the map
    return () => {
      dead = true;
      map.current?.remove();
      map.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the map is made once
  }, []);

  useEffect(() => {
    if (!ready) return;
    const corners = "points" in shown ? shown.points : [];
    // Shown even while it is wrong, or staff could not see what to put right.
    const drawn: GeoJSON.Feature[] = shape ? [{ type: "Feature", properties: {}, geometry: shape }]
      : corners.length > 1 ? [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: corners.length > 2 ? [...corners, corners[0]] : corners } }] : [];
    map.current?.getSource<GeoJSONSource>("area")?.setData(features(drawn));
    map.current?.getSource<GeoJSONSource>("corners")?.setData(features(corners.map((p, i) => point(p, { i }))));
  }, [shown, shape, ready]);

  // After a file or the stored outline is put in, not while drawing: the map must keep still under the pointer.
  const [fit, setFit] = useState(0);
  useEffect(() => {
    if (!ready || !shape || !map.current) return;
    const all = (shape.type === "Polygon" ? shape.coordinates.flat(1) : shape.coordinates.flat(2)) as number[][];
    const [xs, ys] = [all.map((p) => p[0]), all.map((p) => p[1])];
    map.current.fitBounds([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], { padding: 40, duration: 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- see above
  }, [fit, ready]);

  function paste(text: string) {
    const { shape: read } = check({ text });
    const points = editable(read);
    change(points ? { points } : { text });
    setFit((n) => n + 1);
  }
  const drawing = "points" in work;
  const empty = drawing ? work.points.length === 0 : !work.text.trim();
  const total = inside.u + inside.x + inside.c;

  async function submit() {
    if (empty && !window.confirm(`Remove the outline of ${name}? Its positions will no longer be trusted.`)) return;
    const done = await save<AreaSaved>(url, "PATCH", { boundary: shape ? JSON.stringify(shape) : "" }, shape ? "Saved and confirmed." : "Removed.");
    if (done) {
      setSaved(done);
      setPast([]);
    }
  }

  return (
    <div>
      <p>
        {drawing ? "Click the map to add points around the area. Click a side of the outline to add a point there. Drag a point to move it. Click a point to remove it."
          : "This outline came from a file with several parts or many points, so it cannot be changed by hand. Clear it to draw one."}
      </p>
      <div ref={el} className="admin-map outline-map" role="application" aria-label={`Map for drawing the outline of ${name}. An outline can also be pasted below.`} />
      <ul className="legend" aria-label="Key to the map">
        <li><i className="dot-u" />Can be trusted inside an outline</li>
        <li><i className="dot-x" />Cannot be trusted: shared by many projects, or only a pincode&apos;s centre</li>
        <li><i className="dot-c" />Already checked by staff</li>
        {others.length > 0 && <li><i className="dot-line" />Other confirmed areas</li>}
        <li>Large dots are filed under {name}</li>
      </ul>
      <div className="admin-actions">
        <button type="button" className="btn btn-small btn-quiet" disabled={busy || !past.length} onClick={undo}>Undo</button>
        <button type="button" className="btn btn-small btn-quiet" disabled={busy || empty} onClick={() => change({ points: [] })}>Clear</button>
      </div>
      <div role="status">
        {(km2 !== null || (drawing && work.points.length > 0)) && (
          <p className="outline-count">
            {!shape && !error && drawing && `${work.points.length} of at least 4 points. `}
            {km2 !== null && <b>{about(km2, over)}</b>}
            {shape && (
              <>
                {" "}{count(total)} imported {total === 1 ? "position" : "positions"} inside.{" "}
                {count(inside.u)} can be trusted, {count(inside.x)} cannot, {count(inside.c)} already checked.{" "}
                {inside.here + inside.hereOut > 0 && `Of the ${count(inside.here + inside.hereOut)} filed under ${name}, ${count(inside.here)} are inside.`}
              </>
            )}
          </p>
        )}
      </div>
      {unplaced > 0 && <p className="small muted">{count(unplaced)} more projects are filed under {name} but have no pin, mostly because only their pincode is known. They are placed one at a time in position review.</p>}
      {crossing.length > 0 && <p className="outline-warn">It overlaps {crossing.join(", ")}. You can still save it. A pin in both goes to the smaller area.</p>}
      {error && !over && <p className="error" role="alert">{error}</p>}
      <div className="admin-actions">
        <button type="button" className="btn btn-small" disabled={busy || drag !== null || (!shape && !(empty && boundary))} onClick={() => void submit()}>
          {busy ? "Saving…" : empty && boundary ? "Remove the outline" : "Save and confirm"}
        </button>
        {over && <span className="error" role="alert">{error}</span>}
        {said}
      </div>
      {saved && saved.trusted !== null && (
        <p>
          {count(saved.trusted)} positions in {name} are now trusted.{" "}
          {saved.trusted > 0 && <Link href={`/admin/review?area=${slug}`} prefetch={false}>Look at a sample and accept them</Link>}
        </p>
      )}
      {boundary && !confirmed && <p className="small">The stored outline is a draft. It counts for nothing until it is saved here.</p>}
      <details className="outline-paste">
        <summary>Use a GeoJSON file or text instead</summary>
        <div className="admin-grid">
          <label className="field">GeoJSON file
            <input type="file" accept=".geojson,.json,application/geo+json,application/json" onChange={async (e) => {
              const file = e.target.files?.[0];
              if (file) paste(await file.text());
            }} />
          </label>
          <label className="field admin-wide">Or paste the shape here
            <textarea rows={5} spellCheck={false} value={drawing ? (work.points.length > 2 ? JSON.stringify(outlineOf(work.points)) : "") : work.text}
              onChange={(e) => paste(e.target.value)} />
          </label>
        </div>
      </details>
    </div>
  );
}
