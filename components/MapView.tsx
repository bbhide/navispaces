"use client";

import { useEffect, useRef, useState } from "react";
import type { GeoJSONSource, Map as MlMap, Marker } from "maplibre-gl";
import { price } from "@/lib/format";
import { addTowers, createMap, towerColor, towersGeoJSON } from "@/lib/mapkit";
import type { Card } from "@/lib/types";
import { whenNear } from "./whenNear";

interface Props {
  cards: Card[];
  selected: string | null;
  onSelect: (slug: string) => void;
}

/** Stands for "no asking price" in the map's data, where the smallest price of a cluster is worked out. */
const NO_PRICE = 1e12;

/** With more projects than this, price labels cover each other: they are gathered sooner, and one behind another is hidden. */
const MANY = 60;
const clustering = (cards: Card[]) => (cards.length > MANY ? { clusterRadius: 70, clusterMaxZoom: 14 } : { clusterRadius: 48, clusterMaxZoom: 12 });

const pins = (cards: Card[]): GeoJSON.FeatureCollection => ({
  type: "FeatureCollection",
  features: cards.map((c) => ({
    type: "Feature",
    properties: { slug: c.slug, name: c.name, priceMin: c.priceMin ?? NO_PRICE },
    geometry: { type: "Point", coordinates: [c.lon, c.lat] },
  })),
});

export function MapView({ cards, selected, onSelect }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const markers = useRef(new Map<string, Marker>());
  const [tilted, setTilted] = useState(true); // opens in 3D
  const state = useRef({ cards, selected, onSelect, tilted });
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    state.current = { cards, selected, onSelect, tilted };
  });

  useEffect(() => {
    let dead = false;
    let map: MlMap | null = null;
    const held = markers.current;
    const cancel = whenNear(el.current!, async () => {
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
            ...clustering(state.current.cards),
            clusterProperties: { minPrice: ["min", ["get", "priceMin"]] },
          });
          map.addLayer({ id: "projects-hit", type: "circle", source: "projects", paint: { "circle-radius": 1, "circle-opacity": 0 } });
          addTowers(map, towersGeoJSON(state.current.cards), state.current.selected);

          const sync = () => {
            if (!map || !map.isSourceLoaded("projects")) return;
            const seen = new Set<string>();
            for (const f of map.querySourceFeatures("projects")) {
              const p = f.properties as { cluster?: boolean; cluster_id?: number; point_count?: number; minPrice?: number; slug?: string; name?: string; priceMin?: number };
              const id = p.cluster ? `c${p.cluster_id}` : p.slug!;
              if (seen.has(id)) continue;
              seen.add(id);
              if (held.has(id)) continue;
              const coords = (f.geometry as GeoJSON.Point).coordinates as [number, number];
              const b = document.createElement("button");
              b.type = "button";
              if (p.cluster) {
                b.className = "pin pin-cluster";
                const from = p.minPrice! < NO_PRICE ? `from ${price(p.minPrice!)}` : "";
                b.innerHTML = `${p.point_count} projects${from && ` <small>${from}</small>`}`;
                b.setAttribute("aria-label", `${p.point_count} projects ${from}. Zoom in`);
                b.onclick = async () => {
                  const zoom = await (map!.getSource("projects") as GeoJSONSource).getClusterExpansionZoom(p.cluster_id!);
                  map!.easeTo({ center: coords, zoom: zoom + 0.4 });
                };
              } else {
                b.className = "pin";
                const priced = p.priceMin! < NO_PRICE;
                b.textContent = priced ? price(p.priceMin!) : p.name!;
                b.setAttribute("aria-label", priced ? `${p.name}, from ${price(p.priceMin!)}` : `${p.name}, no asking price`);
                b.dataset.slug = p.slug;
                b.onclick = () => state.current.onSelect(p.slug!);
              }
              held.set(id, new ml.Marker({ element: b, anchor: "bottom", offset: [0, -8] }).setLngLat(coords).addTo(map));
            }
            for (const [id, m] of held) {
              if (!seen.has(id)) { m.remove(); held.delete(id); continue; }
              m.getElement().classList.toggle("is-on", id === state.current.selected);
            }
            declutter(map, held, state.current.selected, state.current.cards.length > MANY);
          };
          map.on("render", sync);
          map.on("pitchend", () => setTilted(map!.getPitch() > 20));
          frame(map, ml, state.current.cards, state.current.tilted, false);
          setReady(true);
        });
      } catch {
        if (!dead) setFailed(true);
      }
    });
    return () => {
      dead = true;
      cancel();
      held.forEach((m) => m.remove());
      held.clear();
      map?.remove();
      mapRef.current = null;
    };
  }, []);

  // On phones a strip of cards covers the bottom of the map. The stylesheet says how much, so the map centres above it.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const apply = () => {
      const bottom = parseFloat(getComputedStyle(el.current!).getPropertyValue("--map-inset-bottom")) || 0;
      if (map.getPadding().bottom !== bottom) map.setPadding({ top: 0, left: 0, right: 0, bottom });
      // Start with the map credits folded behind their "i" button on phones, where they would cover the list button.
      if (bottom > 0) {
        const credits = el.current!.querySelector(".maplibregl-ctrl-attrib");
        credits?.classList.remove("maplibregl-compact-show");
        credits?.removeAttribute("open");
      }
    };
    apply();
    window.addEventListener("resize", apply);
    return () => window.removeEventListener("resize", apply);
  }, [ready]);

  // New filter result: redraw pins and towers, and frame them.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const source = map.getSource("projects") as GeoJSONSource;
    source.setClusterOptions({ cluster: true, ...clustering(cards) });
    source.setData(pins(cards));
    (map.getSource("towers") as GeoJSONSource).setData(towersGeoJSON(cards));
    import("maplibre-gl").then((ml) => frame(map, ml, cards, state.current.tilted, true));
  }, [cards, ready]);

  // Selection from the list: go there.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    map.setPaintProperty("towers", "fill-extrusion-color", towerColor(selected));
    const c = cards.find((x) => x.slug === selected);
    if (c) map.flyTo({ center: [c.lon, c.lat], zoom: Math.max(map.getZoom(), tilted || cards.length > MANY ? 15.6 : 14.2), speed: 1.4 });
    else map.triggerRepaint();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, ready]);

  function toggle3d() {
    const map = mapRef.current;
    if (!map) return;
    const next = !tilted;
    setTilted(next);
    const c = cards.find((x) => x.slug === selected);
    if (!c) return void import("maplibre-gl").then((ml) => frame(map, ml, cards, next, true));
    if (next) map.flyTo({ center: [c.lon, c.lat], zoom: 15.6, ...TILT, speed: 1.2 });
    else map.easeTo({ pitch: 0, bearing: 0 });
  }

  return (
    <>
      <div ref={el} className="map" role="application" aria-label="Map of projects. Every project on it is also in the list." />
      <div className="map-tools">
        <button className="btn btn-quiet btn-small" onClick={toggle3d} disabled={!ready || cards.length === 0} aria-pressed={tilted}>
          {tilted ? "Flat map" : "See towers in 3D"}
        </button>
      </div>
      {failed && <p className="map-note">The map could not load. The list still works.</p>}
      {/* In the page from the start, so that nothing large is drawn late. */}
      {!failed && tilted && <p className="map-note">Towers are indicative, drawn taller when zoomed out.</p>}
    </>
  );
}

/** Hides a label that would sit on another. The chosen project keeps its label, then the nearest ones do. */
function declutter(map: MlMap, held: Map<string, Marker>, selected: string | null, on: boolean) {
  const all = [...held].map(([id, m]) => {
    const el = m.getElement();
    const { x, y } = map.project(m.getLngLat());
    return { el, first: id === selected, x, y, w: el.offsetWidth, h: el.offsetHeight };
  });
  all.sort((a, b) => Number(b.first) - Number(a.first) || b.y - a.y);
  const kept: typeof all = [];
  for (const p of all) {
    const covered = on && kept.some((k) => Math.abs(k.x - p.x) < (k.w + p.w) / 2 && p.y - p.h < k.y && k.y - k.h < p.y);
    p.el.style.visibility = covered ? "hidden" : "";
    if (!covered) kept.push(p);
  }
}

const TILT = { pitch: 60, bearing: -24 };
/** Towers are too small to see when zoomed out further than this. */
const TOWER_ZOOM = 12.8;

/**
 * Frames the projects. Flat shows all of them. In 3D, projects spread across several areas would leave the towers too
 * small to see, so it frames the first project's area and the rest are a drag or an area button away.
 */
function frame(map: MlMap, ml: typeof import("maplibre-gl"), cards: Card[], tilted: boolean, animate: boolean) {
  if (!cards.length) return;
  const near = tilted ? cards.filter((c) => c.node === cards[0].node) : cards;
  const b = new ml.LngLatBounds();
  near.forEach((c) => b.extend([c.lon, c.lat]));
  const padding = { top: 90, bottom: 60, left: 60, right: 60 };
  if (!tilted) return void map.fitBounds(b, { padding, maxZoom: 14, pitch: 0, bearing: 0, animate, duration: 700 });
  const camera = map.cameraForBounds(b, { padding, maxZoom: 15.6, bearing: TILT.bearing });
  map.easeTo({ center: b.getCenter(), zoom: Math.max(camera?.zoom ?? TOWER_ZOOM, TOWER_ZOOM), ...TILT, animate, duration: 700 });
}
