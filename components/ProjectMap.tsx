"use client";

import { useEffect, useRef, useState } from "react";
import type { Map as MlMap } from "maplibre-gl";
import { addTowers, createMap, towersGeoJSON } from "@/lib/mapkit";
import type { NearPlace } from "@/lib/types";
import { whenNear } from "./whenNear";

interface Props {
  project: { slug: string; name: string; lat: number; lon: number; towers: number; floors: number };
  places: NearPlace[];
}

/** The opening view: close in and tilted, so the towers show. */
const TOWERS = { zoom: 16.2, pitch: 62, bearing: -28 };

export function ProjectMap({ project: p, places }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const [view, setView] = useState<"area" | "towers">("towers");
  // A button can be pressed before the map is there.
  const wanted = useRef(view);

  useEffect(() => {
    let dead = false;
    let map: MlMap | null = null;
    const cancel = whenNear(el.current!, () => void (async () => {
      const made = await createMap(el.current!, { center: [p.lon, p.lat], ...TOWERS, cooperativeGestures: true });
      if (dead) return made.map.remove();
      map = made.map;
      mapRef.current = map;
      const { ml } = made;
      map.on("load", () => {
        if (!map) return;
        addTowers(map, towersGeoJSON([p]), p.slug);
        const pin = document.createElement("div");
        pin.className = "pin";
        pin.textContent = p.name;
        new ml.Marker({ element: pin, anchor: "bottom", offset: [0, -8] }).setLngLat([p.lon, p.lat]).addTo(map);
        for (const pl of places) {
          const d = document.createElement("div");
          d.className = `dot dot-${pl.kind}`;
          d.innerHTML = "<i></i><span></span>";
          d.lastElementChild!.textContent = pl.name;
          new ml.Marker({ element: d, anchor: "left", offset: [-6, 0] }).setLngLat([pl.lon, pl.lat]).addTo(map);
        }
        if (wanted.current === "area") show("area");
      });
    })().catch(() => {}));
    return () => {
      dead = true;
      cancel();
      map?.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.slug]);

  function show(next: "area" | "towers") {
    setView(next);
    wanted.current = next;
    const map = mapRef.current;
    if (!map) return;
    if (next === "towers") map.flyTo({ center: [p.lon, p.lat], ...TOWERS, speed: 1.2 });
    else {
      const lons = [p.lon, ...places.map((x) => x.lon)];
      const lats = [p.lat, ...places.map((x) => x.lat)];
      map.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], {
        padding: { top: 50, bottom: 40, left: 40, right: 110 }, maxZoom: 14.5, pitch: 0, bearing: 0,
      });
    }
  }

  return (
    <div className="where-map" data-tool="map">
      <div ref={el} className="map" role="application" aria-label={`Map around ${p.name}. The places on it and their distances are listed after it.`} />
      <div className="map-tools">
        <button className="btn btn-quiet btn-small" aria-pressed={view === "towers"} onClick={() => show("towers")}>Towers in 3D</button>
        <button className="btn btn-quiet btn-small" data-tool="nearby" aria-pressed={view === "area"} onClick={() => show("area")}>Neighbourhood</button>
      </div>
    </div>
  );
}
