"use client";

import { useEffect, useRef, useState } from "react";
import type { GeoJSONSource, Map as MlMap, Marker } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { price } from "@/lib/format";
import { addTowers, createMap, towerColor, towersGeoJSON } from "@/lib/mapkit";
import type { Card } from "@/lib/types";

interface Props {
  cards: Card[];
  selected: string | null;
  onSelect: (slug: string) => void;
}

const pins = (cards: Card[]): GeoJSON.FeatureCollection => ({
  type: "FeatureCollection",
  features: cards.map((c) => ({
    type: "Feature",
    properties: { slug: c.slug, name: c.name, priceMin: c.priceMin },
    geometry: { type: "Point", coordinates: [c.lon, c.lat] },
  })),
});

export function MapView({ cards, selected, onSelect }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const markers = useRef(new Map<string, Marker>());
  const state = useRef({ cards, selected, onSelect });
  const [ready, setReady] = useState(false);
  const [tilted, setTilted] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    state.current = { cards, selected, onSelect };
  });

  useEffect(() => {
    let dead = false;
    let map: MlMap | null = null;
    const held = markers.current;
    (async () => {
      try {
        const made = await createMap(el.current!, { center: [73.07, 19.01], zoom: 10.6, maxZoom: 18, minZoom: 9 });
        if (dead) return made.map.remove();
        map = made.map;
        const { ml } = made;
        mapRef.current = map;
        map.on("load", () => {
          if (dead || !map) return;
          map.addSource("projects", {
            type: "geojson",
            data: pins(state.current.cards),
            cluster: true,
            clusterRadius: 48,
            clusterMaxZoom: 12,
            clusterProperties: { minPrice: ["min", ["get", "priceMin"]] },
          });
          map.addLayer({ id: "projects-hit", type: "circle", source: "projects", paint: { "circle-radius": 1, "circle-opacity": 0 } });
          addTowers(map, towersGeoJSON(state.current.cards), state.current.selected);

          const sync = () => {
            if (!map || !map.isSourceLoaded("projects")) return;
            const seen = new Set<string>();
            for (const f of map.querySourceFeatures("projects")) {
              const p = f.properties as { cluster?: boolean; cluster_id?: number; point_count?: number; minPrice?: number; slug?: string; priceMin?: number };
              const id = p.cluster ? `c${p.cluster_id}` : p.slug!;
              if (seen.has(id)) continue;
              seen.add(id);
              if (held.has(id)) continue;
              const coords = (f.geometry as GeoJSON.Point).coordinates as [number, number];
              const b = document.createElement("button");
              b.type = "button";
              if (p.cluster) {
                b.className = "pin pin-cluster";
                b.innerHTML = `${p.point_count} projects<small>from ${price(p.minPrice!)}</small>`;
                b.onclick = async () => {
                  const zoom = await (map!.getSource("projects") as GeoJSONSource).getClusterExpansionZoom(p.cluster_id!);
                  map!.easeTo({ center: coords, zoom: zoom + 0.4 });
                };
              } else {
                b.className = "pin";
                b.textContent = price(p.priceMin!);
                b.setAttribute("aria-label", `${p.slug!.replace(/-/g, " ")}, from ${price(p.priceMin!)}`);
                b.dataset.slug = p.slug;
                b.onclick = () => state.current.onSelect(p.slug!);
              }
              held.set(id, new ml.Marker({ element: b, anchor: "bottom", offset: [0, -8] }).setLngLat(coords).addTo(map));
            }
            for (const [id, m] of held) {
              if (!seen.has(id)) { m.remove(); held.delete(id); continue; }
              m.getElement().classList.toggle("is-on", id === state.current.selected);
            }
          };
          map.on("render", sync);
          map.on("pitchend", () => setTilted(map!.getPitch() > 20));
          fit(map, ml, state.current.cards, false);
          setReady(true);
        });
      } catch {
        if (!dead) setFailed(true);
      }
    })();
    return () => {
      dead = true;
      held.forEach((m) => m.remove());
      held.clear();
      map?.remove();
      mapRef.current = null;
    };
  }, []);

  // New filter result: redraw pins and towers, and frame them.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    (map.getSource("projects") as GeoJSONSource).setData(pins(cards));
    (map.getSource("towers") as GeoJSONSource).setData(towersGeoJSON(cards));
    import("maplibre-gl").then((ml) => fit(map, ml, cards, true));
  }, [cards, ready]);

  // Selection from the list: go there.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    map.setPaintProperty("towers", "fill-extrusion-color", towerColor(selected));
    const c = cards.find((x) => x.slug === selected);
    if (c) map.flyTo({ center: [c.lon, c.lat], zoom: Math.max(map.getZoom(), tilted ? 15.6 : 14.2), speed: 1.4 });
    else map.triggerRepaint();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, ready]);

  function toggle3d() {
    const map = mapRef.current;
    if (!map) return;
    if (tilted) return void map.easeTo({ pitch: 0, bearing: 0 });
    const c = cards.find((x) => x.slug === selected) ?? cards[0];
    if (!c) return;
    if (!selected) onSelect(c.slug);
    map.flyTo({ center: [c.lon, c.lat], zoom: 15.6, pitch: 60, bearing: -24, speed: 1.2 });
  }

  return (
    <>
      <div ref={el} className="map" role="application" aria-label="Map of projects" />
      <div className="map-tools">
        <button className="btn btn-quiet btn-small" onClick={toggle3d} disabled={!ready || cards.length === 0} aria-pressed={tilted}>
          {tilted ? "Flat map" : "See towers in 3D"}
        </button>
      </div>
      {failed && <p className="map-note">The map could not load. The list still works.</p>}
      {tilted && <p className="map-note">Tower heights follow each project&rsquo;s floor count. Shapes are indicative.</p>}
    </>
  );
}

function fit(map: MlMap, ml: typeof import("maplibre-gl"), cards: Card[], animate: boolean) {
  if (!cards.length) return;
  const b = new ml.LngLatBounds();
  cards.forEach((c) => b.extend([c.lon, c.lat]));
  map.fitBounds(b, { padding: { top: 90, bottom: 60, left: 60, right: 60 }, maxZoom: 14, pitch: 0, bearing: 0, animate, duration: 700 });
}
