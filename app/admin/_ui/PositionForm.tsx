"use client";

import { useEffect, useRef, useState } from "react";
import type { Map as MlMap, Marker } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { whenNear } from "@/components/whenNear";
import { createMap } from "@/lib/mapkit";
import { useSave } from "./SaveForm";

interface Props { url: string; lat: number | null; lon: number | null; checked: boolean; centre: { lat: number; lon: number } }

const at = (lat: string, lon: string) => {
  const p = { lat: Number(lat), lon: Number(lon) };
  return lat.trim() && lon.trim() && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180 ? p : null;
};

/** The pin: typed, clicked or dragged. Moving it takes the "checked" tick off, because that said the old place was right. */
export function PositionForm({ url, lat: lat0, lon: lon0, checked: checked0, centre }: Props) {
  const { save, busy, said, problem, setProblem } = useSave();
  const [lat, setLat] = useState(lat0 === null ? "" : String(lat0));
  const [lon, setLon] = useState(lon0 === null ? "" : String(lon0));
  const [checked, setChecked] = useState(checked0);
  const [ready, setReady] = useState(false);
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<MlMap | null>(null);
  const marker = useRef<Marker | null>(null);

  useEffect(() => {
    let dead = false;
    // Its tab may be out of sight, where a map would be made with no size.
    const stop = whenNear(el.current!, () => void (async () => {
      const start = lat0 === null || lon0 === null ? centre : { lat: lat0, lon: lon0 };
      const { ml, map: made } = await createMap(el.current!, { center: [start.lon, start.lat], zoom: lat0 === null ? 12 : 15 });
      if (dead) return made.remove();
      map.current = made;
      const move = (p: { lat: number; lng: number }) => {
        setLat(p.lat.toFixed(6));
        setLon(p.lng.toFixed(6));
        setChecked(false);
        setProblem(null); // a confirmation is for the pin that was refused, not this one
      };
      const pin = new ml.Marker({ color: "#10261f", draggable: true });
      pin.on("dragend", () => move(pin.getLngLat()));
      made.on("click", (e) => move(e.lngLat));
      marker.current = pin;
      setReady(true);
    })().catch(() => {})); // the boxes work without the map
    return () => {
      dead = true;
      stop();
      map.current?.remove();
      map.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the map is made once
  }, []);

  useEffect(() => {
    const p = at(lat, lon);
    if (!ready || !map.current || !marker.current) return;
    if (p) marker.current.setLngLat([p.lon, p.lat]).addTo(map.current);
    else marker.current.remove();
  }, [lat, lon, ready]);

  function typed(set: (v: string) => void, v: string) {
    set(v);
    setChecked(false);
    setProblem(null);
  }
  function find() {
    const p = at(lat, lon);
    if (p) map.current?.flyTo({ center: [p.lon, p.lat], zoom: 16 });
  }

  return (
    <form onSubmit={(e) => { e.preventDefault(); void save(url, "PUT", { lat, lon, checked }); }}>
      <div ref={el} className="admin-map" role="application" aria-label="Map. Click to place the pin." />
      <div className="admin-grid">
        <label className="field">Latitude<input type="text" inputMode="decimal" value={lat} onChange={(e) => typed(setLat, e.target.value)} onBlur={find} /></label>
        <label className="field">Longitude<input type="text" inputMode="decimal" value={lon} onChange={(e) => typed(setLon, e.target.value)} onBlur={find} /></label>
      </div>
      <label className="admin-tick">
        <input type="checkbox" checked={checked} onChange={(e) => { setChecked(e.target.checked); setProblem(null); }} />
        <span>Position checked. I have confirmed that the pin is on the project&apos;s site. Your name and the time are recorded.</span>
      </label>
      <div className="admin-actions">
        <button className="btn btn-small" disabled={busy}>{busy ? "Saving…" : "Save position"}</button>
        {said}
      </div>
      {problem?.confirm && (
        <div>
          <p>Saving anyway moves the project to {problem.confirm.moveTo ?? "no area"}. A project with no area is not shown to the public.</p>
          <button type="button" className="btn btn-small btn-quiet" disabled={busy} onClick={() => void save(url, "PUT", { lat, lon, checked, confirmed: true })}>
            Save anyway and move it to {problem.confirm.moveTo ?? "no area"}
          </button>
        </div>
      )}
    </form>
  );
}
