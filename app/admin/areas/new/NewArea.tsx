"use client";

import { useEffect, useRef, useState } from "react";
import type { Map as MlMap, Marker } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { slugify } from "@/lib/admin/fields";
import { createMap } from "@/lib/mapkit";
import { useSave } from "../../_ui/SaveForm";

/** Name, address and centre. The outline is drawn on the area's own page, which opens next. */
export function NewArea() {
  const { save, busy, said, router } = useSave();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState<string | null>(null); // null: made from the name
  const [lat, setLat] = useState("");
  const [lon, setLon] = useState("");
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<MlMap | null>(null);
  const pin = useRef<Marker | null>(null);

  useEffect(() => {
    let dead = false;
    (async () => {
      const { ml, map: made } = await createMap(el.current!, { center: [73.05, 19.02], zoom: 10.5 });
      if (dead) return made.remove();
      map.current = made;
      pin.current = new ml.Marker({ color: "#10261f" });
      made.on("click", (e) => {
        setLat(e.lngLat.lat.toFixed(6));
        setLon(e.lngLat.lng.toFixed(6));
      });
    })().catch(() => {}); // the boxes work without the map
    return () => {
      dead = true;
      map.current?.remove();
      map.current = null;
    };
  }, []);
  useEffect(() => {
    const at = { lat: Number(lat), lon: Number(lon) };
    if (!map.current || !pin.current) return;
    if (lat.trim() && lon.trim() && Math.abs(at.lat) <= 90 && Math.abs(at.lon) <= 180) pin.current.setLngLat([at.lon, at.lat]).addTo(map.current);
    else pin.current.remove();
  }, [lat, lon]);

  return (
    <form onSubmit={async (e) => {
      e.preventDefault();
      const done = await save<{ slug: string }>("/api/admin/areas", "POST", { name, slug: slug ?? slugify(name), lat, lon }, "Added.");
      if (done) router.push(`/admin/areas/${done.slug}`);
    }}>
      <div className="admin-grid">
        <label className="field">Name<input type="text" value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} /></label>
        <label className="field">Address, after /navi-mumbai/<input type="text" value={slug ?? slugify(name)} onChange={(e) => setSlug(e.target.value)} required maxLength={60} /></label>
      </div>
      <p>Click the map at the middle of the area.</p>
      <div ref={el} className="admin-map" role="application" aria-label="Map. Click to set the centre." />
      <div className="admin-grid">
        <label className="field">Latitude<input type="text" inputMode="decimal" value={lat} onChange={(e) => setLat(e.target.value)} required /></label>
        <label className="field">Longitude<input type="text" inputMode="decimal" value={lon} onChange={(e) => setLon(e.target.value)} required /></label>
      </div>
      <div className="admin-actions"><button className="btn btn-small" disabled={busy}>{busy ? "Saving…" : "Add area"}</button>{said}</div>
    </form>
  );
}
