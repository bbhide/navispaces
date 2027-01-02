"use client";

import { useEffect, useRef } from "react";
import "maplibre-gl/dist/maplibre-gl.css";
import { createMap } from "@/lib/mapkit";
import type { Boundary } from "@/lib/types";
import { useSave } from "../../_ui/SaveForm";

interface Props {
  areas: { slug: string; name: string; boundary: Boundary; draft: boolean }[];
  dots: [number, number][];
}

/** Read-only: every outline and every imported position, and one button that confirms the drafts together. */
export function AllAreas({ areas, dots }: Props) {
  const { save, busy, said } = useSave();
  const el = useRef<HTMLDivElement>(null);
  const drafts = areas.filter((a) => a.draft).length;

  useEffect(() => {
    let dead = false;
    let remove = () => {};
    (async () => {
      const { map } = await createMap(el.current!, { center: [73.05, 19.02], zoom: 10.3 });
      if (dead) return map.remove();
      remove = () => map.remove();
      map.on("load", () => {
        map.addSource("areas", {
          type: "geojson",
          data: { type: "FeatureCollection", features: areas.map((a) => ({ type: "Feature", properties: { name: a.name, draft: a.draft }, geometry: a.boundary })) },
        });
        map.addSource("dots", {
          type: "geojson",
          data: { type: "FeatureCollection", features: dots.map((d) => ({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: d } })) },
        });
        map.addLayer({ id: "area-fill", type: "fill", source: "areas", paint: { "fill-color": "#0f6b4f", "fill-opacity": 0.08 } });
        map.addLayer({ id: "area-line", type: "line", source: "areas", filter: ["!", ["get", "draft"]], paint: { "line-color": "#0f6b4f", "line-width": 2 } });
        map.addLayer({ id: "area-draft", type: "line", source: "areas", filter: ["get", "draft"], paint: { "line-color": "#b4541a", "line-width": 2, "line-dasharray": [2, 2] } });
        map.addLayer({ id: "dots", type: "circle", source: "dots", paint: { "circle-radius": 3, "circle-color": "#10261f", "circle-opacity": 0.55 } });
        map.addLayer({
          id: "area-name", type: "symbol", source: "areas",
          layout: { "text-field": ["get", "name"], "text-size": 13, "text-font": ["Noto Sans Bold"] },
          paint: { "text-color": "#10261f", "text-halo-color": "#fff", "text-halo-width": 2 },
        });
      });
    })().catch(() => {});
    return () => {
      dead = true;
      remove();
    };
  }, [areas, dots]);

  return (
    <>
      <div ref={el} className="admin-map admin-map-tall" role="region" aria-label="Map of every area outline and imported project" />
      {drafts > 0 ? (
        <p>
          <button
            type="button" className="btn" disabled={busy}
            onClick={async () => {
              if (!window.confirm(`Confirm all ${drafts} draft outlines? Projects inside them will be filed under those areas.`)) return;
              await save("/api/admin/areas/confirm", "POST", {}, "Confirmed. Positions inside the outlines are ready to accept under Review.");
            }}
          >
            Confirm all {drafts} draft outlines
          </button>
        </p>
      ) : <p className="muted">Every outline is confirmed.</p>}
      {said}
    </>
  );
}
