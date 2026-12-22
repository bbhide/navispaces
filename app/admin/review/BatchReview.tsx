"use client";

import { useEffect, useRef } from "react";
import type { Map as MlMap } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { Batch } from "@/lib/import/review";
import { createMap } from "@/lib/mapkit";
import { useSave } from "../_ui/SaveForm";

/** A sample of one area's trusted positions on the map, and one button to accept them all. */
export function BatchReview({ batch }: { batch: Batch }) {
  const { save, busy, said, router } = useSave();
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<MlMap | null>(null);
  const { boundary, sample, total, name } = batch;

  useEffect(() => {
    let dead = false;
    (async () => {
      const all = (boundary.type === "Polygon" ? boundary.coordinates.flat(1) : boundary.coordinates.flat(2)) as number[][];
      const [xs, ys] = [all.map((p) => p[0]), all.map((p) => p[1])];
      const { ml, map: made } = await createMap(el.current!, {
        bounds: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], fitBoundsOptions: { padding: 30 },
      });
      if (dead) return made.remove();
      map.current = made;
      made.on("load", () => {
        made.addSource("area", { type: "geojson", data: { type: "Feature", properties: {}, geometry: boundary } });
        made.addLayer({ id: "area", type: "line", source: "area", paint: { "line-color": "#10261f", "line-width": 2 } });
      });
      for (const s of sample) {
        new ml.Marker({ color: "#1c7c74", scale: 0.7 }).setLngLat([s.lon, s.lat]).setPopup(new ml.Popup({ offset: 20 }).setText(s.name)).addTo(made);
      }
    })().catch(() => {});
    return () => {
      dead = true;
      map.current?.remove();
      map.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the page gives each batch its own map
  }, []);

  const n = total.toLocaleString("en-IN");
  async function accept() {
    if (!window.confirm(`Accept ${n} positions in ${name} as they stand? They will count as checked by you.`)) return;
    const done = await save<{ accepted: number }>("/api/admin/review/trusted", "POST", { area: batch.slug, key: batch.key }, "Accepted.");
    if (done) router.push("/admin/review?state=accepted");
  }
  return (
    <div className="review">
      <ul className="review-list">
        {sample.map((s) => (
          <li key={s.id}>
            <button type="button" onClick={() => map.current?.flyTo({ center: [s.lon, s.lat], zoom: 16 })}>
              <strong>{s.name}</strong>
              <span className="small muted">{s.filed || "No place name filed"}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="review-one">
        <h2>{name}</h2>
        <p>
          {sample.length < total ? `${sample.length} of the ${n} trusted positions, picked at random.` : `All ${n} trusted positions.`} Choose
          one to see where its pin is. If several are wrong, do not accept: the outline or the register&apos;s pins need a closer look.
        </p>
        <div ref={el} className="admin-map" role="application" aria-label={`Map of trusted positions in ${name}`} />
        <div className="admin-actions">
          <button type="button" className="btn btn-small" disabled={busy} onClick={() => void accept()}>Accept {n} trusted positions in {name}</button>
          {said}
        </div>
      </div>
    </div>
  );
}
