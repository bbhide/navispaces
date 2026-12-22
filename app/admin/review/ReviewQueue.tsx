"use client";

import { useEffect, useRef, useState } from "react";
import type { Map as MlMap, Marker } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { ReviewItem, ReviewState } from "@/lib/import/review";
import { createMap } from "@/lib/mapkit";
import type { NodeInfo } from "@/lib/types";
import { useSave } from "../_ui/SaveForm";

interface Pin { lat: number; lon: number }
const pinOf = (i: ReviewItem): Pin | null => (i.lat === null || i.lon === null ? null : { lat: i.lat, lon: i.lon });

/** One page of the queue. The chosen project's pin can be dragged, or placed with a click where the register has none. */
export function ReviewQueue({ items, state, nodes }: { items: ReviewItem[]; state: ReviewState; nodes: NodeInfo[] }) {
  const { save, busy, said } = useSave();
  const [item, setItem] = useState(items[0]);
  const [pin, setPin] = useState(() => pinOf(items[0]));
  const [node, setNode] = useState(items[0].node ?? "");
  const [ready, setReady] = useState(false);
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<MlMap | null>(null);
  const marker = useRef<Marker | null>(null);
  const open = state !== "accepted";

  function choose(i: ReviewItem) {
    setItem(i);
    setPin(pinOf(i));
    setNode(i.node ?? "");
  }

  useEffect(() => {
    let dead = false;
    (async () => {
      const { ml, map: made } = await createMap(el.current!, { center: [73.07, 19.01], zoom: 11 });
      if (dead) return made.remove();
      map.current = made;
      const move = (p: { lat: number; lng: number }) => setPin({ lat: Number(p.lat.toFixed(6)), lon: Number(p.lng.toFixed(6)) });
      const dot = new ml.Marker({ color: "#c8372d", draggable: open });
      dot.on("dragend", () => move(dot.getLngLat()));
      if (open) made.on("click", (e) => move(e.lngLat));
      marker.current = dot;
      made.on("load", () => {
        made.addSource("areas", {
          type: "geojson",
          data: {
            type: "FeatureCollection",
            features: nodes.flatMap((n) => (n.boundary ? [{ type: "Feature" as const, properties: {}, geometry: n.boundary }] : [])),
          },
        });
        made.addLayer({ id: "areas-line", type: "line", source: "areas", paint: { "line-color": "#1c7c74", "line-width": 2 } });
      });
      setReady(true);
    })().catch(() => {});
    return () => {
      dead = true;
      map.current?.remove();
      map.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the map is made once
  }, []);

  useEffect(() => {
    if (!ready || !map.current || !marker.current) return;
    if (pin) marker.current.setLngLat([pin.lon, pin.lat]).addTo(map.current);
    else marker.current.remove();
  }, [pin, ready]);

  // Where there is no pin the map starts at the area the filing names, with nothing marked on it.
  useEffect(() => {
    const p = pinOf(item) ?? nodes.find((n) => n.slug === item.filedNode);
    if (ready && p) map.current?.jumpTo({ center: [p.lon, p.lat], zoom: item.lat === null ? 12.5 : 15 });
  }, [item, nodes, ready]);

  const url = `/api/admin/review/${item.id}`;
  return (
    <div className="review">
      <ul className="review-list">
        {items.map((i) => (
          <li key={i.id}>
            <button type="button" aria-current={i.id === item.id} onClick={() => choose(i)}>
              <strong>{i.name}</strong>
              <span className="small muted">{i.filed || "No place name filed"}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="review-one">
        <h2>{item.name}</h2>
        {open && item.reason && <p><strong>Why it is not trusted:</strong> {item.reason}.</p>}
        <p className="small">
          {item.promoter && <>{item.promoter}. </>}Filed under: {item.filed || "no place name"}.{" "}
          {item.recordUrl && <a href={item.recordUrl} target="_blank" rel="noreferrer">MahaRERA record {item.reraNo}</a>}{" "}
          <a href={`/admin/projects/${item.slug}`}>Project page</a>
        </p>
        {item.heldReason && <p className="small muted">Held: {item.heldReason}.</p>}
        <div ref={el} className="admin-map" role="application" aria-label="Map of the position" />
        <p className="small">
          {pin ? <>Pin at {pin.lat}, {pin.lon}. <a href={`https://www.openstreetmap.org/?mlat=${pin.lat}&mlon=${pin.lon}#map=17/${pin.lat}/${pin.lon}`} target="_blank" rel="noreferrer">Open in OpenStreetMap</a></>
            : open ? "No pin. Click the map to place one." : "No pin."}
        </p>
        {open && (
          <>
            <div className="admin-grid">
              <label className="field">Area
                <select value={node} onChange={(e) => setNode(e.target.value)}>
                  <option value="">None of our areas</option>
                  {nodes.map((n) => <option key={n.slug} value={n.slug}>{n.name}</option>)}
                </select>
              </label>
            </div>
            <div className="admin-actions">
              <button type="button" className="btn btn-small" disabled={busy || !pin}
                onClick={() => void save(url, "POST", { action: "accept", ...pin, node: node || null }, "Accepted.")}>Accept this position</button>
              {state !== "rejected" && item.lat !== null && (
                <button type="button" className="btn btn-small btn-quiet" disabled={busy}
                  onClick={() => void save(url, "POST", { action: "reject" }, "Rejected.")}>Reject the pin</button>
              )}
              {state === "trusted" && (
                <button type="button" className="btn btn-small btn-quiet" disabled={busy}
                  onClick={() => {
                    if (window.confirm(`Accept all ${items.length} positions on this page as they stand?`))
                      void save("/api/admin/review/trusted", "POST", { ids: items.map((i) => i.id) }, "Accepted.");
                  }}>Accept all {items.length} on this page</button>
              )}
            </div>
          </>
        )}
        {said}
      </div>
    </div>
  );
}
