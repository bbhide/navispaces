"use client";

import { useEffect, useRef, useState } from "react";
import type { GeoJSONSource, Map as MlMap } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { readBoundary } from "@/lib/admin/geojson";
import { createMap } from "@/lib/mapkit";
import type { Boundary } from "@/lib/types";
import { useSave } from "./SaveForm";

interface Props { url: string; boundary: Boundary | null; confirmed: boolean; centre: { lat: number; lon: number } }

const NOTHING: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };

function read(text: string): { shape: Boundary | null; error: string } {
  if (!text.trim()) return { shape: null, error: "" };
  try {
    return { shape: readBoundary(text), error: "" };
  } catch (e) {
    return { shape: null, error: (e as Error).message };
  }
}

/** An area's outline, pasted or read from a file, and drawn on the map before it is saved. */
export function BoundaryForm({ url, boundary, confirmed, centre }: Props) {
  const { save, busy, said } = useSave();
  const [text, setText] = useState(() => (boundary ? JSON.stringify(boundary) : ""));
  const [ready, setReady] = useState(false);
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<MlMap | null>(null);
  const { shape, error } = read(text);

  useEffect(() => {
    let dead = false;
    (async () => {
      const { map: made } = await createMap(el.current!, { center: [centre.lon, centre.lat], zoom: 11 });
      if (dead) return made.remove();
      map.current = made;
      made.on("load", () => {
        made.addSource("area", { type: "geojson", data: NOTHING });
        made.addLayer({ id: "area-fill", type: "fill", source: "area", paint: { "fill-color": "#f4c430", "fill-opacity": 0.35 } });
        made.addLayer({ id: "area-line", type: "line", source: "area", paint: { "line-color": "#10261f", "line-width": 2 } });
        setReady(true);
      });
    })().catch(() => {});
    return () => {
      dead = true;
      map.current?.remove();
      map.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the map is made once
  }, []);

  useEffect(() => {
    if (!ready || !map.current) return;
    const { shape: s } = read(text);
    map.current.getSource<GeoJSONSource>("area")?.setData(s ? { type: "Feature", properties: {}, geometry: s } : NOTHING);
    if (!s) return;
    const points = (s.type === "Polygon" ? s.coordinates.flat(1) : s.coordinates.flat(2)) as number[][];
    const box = points.reduce(([w, so, e, n], [x, y]) => [Math.min(w, x), Math.min(so, y), Math.max(e, x), Math.max(n, y)], [180, 90, -180, -90]);
    map.current.fitBounds(box as [number, number, number, number], { padding: 30, duration: 0 });
  }, [text, ready]);

  return (
    <form onSubmit={(e) => {
      e.preventDefault();
      if (!text.trim() && boundary && !window.confirm("Remove this area's boundary?")) return;
      void save(url, "PATCH", { boundary: text });
    }}>
      <div ref={el} className="admin-map" role="application" aria-label="Map of the boundary" />
      <div className="admin-grid">
        <label className="field">GeoJSON file
          <input type="file" accept=".geojson,.json,application/geo+json,application/json" onChange={async (e) => {
            const file = e.target.files?.[0];
            if (file) setText(await file.text());
          }} />
        </label>
        <label className="field admin-wide">Or paste the shape here. Leave it empty for no boundary.
          <textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} />
        </label>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="admin-actions">
        <button className="btn btn-small" disabled={busy || Boolean(error) || (!shape && !boundary)}>
          {busy ? "Saving…" : boundary && !confirmed && shape ? "Confirm this boundary" : "Save boundary"}
        </button>
        {said}
      </div>
    </form>
  );
}
