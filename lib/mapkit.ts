"use client";

import type { Map as MlMap, MapOptions } from "maplibre-gl";
import { towerFootprints } from "./geo";

export const MAP_STYLE = "https://tiles.openfreemap.org/styles/positron";
export const FLOOR_M = 3.1;

type Ml = typeof import("maplibre-gl");
let lib: Promise<Ml> | null = null;

/** Loads the map library in the browser only, once. */
export function loadMapLibrary(): Promise<Ml> {
  if (!lib) {
    // The stylesheet comes with the library, so a page with no map on screen yet does not wait for it.
    lib = Promise.all([import("maplibre-gl"), import("maplibre-gl/dist/maplibre-gl.css")]).then(([ml]) => {
      ml.setWorkerUrl("/maplibre/maplibre-gl-worker.mjs");
      return ml;
    });
  }
  return lib;
}

export async function createMap(container: HTMLElement, options: Omit<MapOptions, "container" | "style">) {
  const ml = await loadMapLibrary();
  const map = new ml.Map({ container, style: MAP_STYLE, attributionControl: { compact: true }, ...options });
  // In development React starts each map twice. Removing the first takes this class, and with it the stylesheet that
  // keeps the map inside its box, away from the second.
  map.on("remove", () => queueMicrotask(() => {
    if (container.querySelector(".maplibregl-canvas-container")) container.classList.add("maplibregl-map");
  }));
  map.addControl(new ml.NavigationControl({ visualizePitch: true }), "top-right");
  return { ml, map };
}

interface TowerInput { slug: string; lat: number; lon: number; towers: number; floors: number }

export function towersGeoJSON(items: TowerInput[]): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: items.flatMap((p) =>
      towerFootprints(p.lat, p.lon, p.towers).map((coordinates, i) => ({
        type: "Feature" as const,
        properties: { slug: p.slug, height: (p.floors - (i % 2 === 1 ? Math.round(p.floors * 0.12) : 0)) * FLOOR_M },
        geometry: { type: "Polygon" as const, coordinates },
      })),
    ),
  };
}

/** Towers drawn as blocks, height from the floor count. Shown once zoomed in. */
export function addTowers(map: MlMap, data: GeoJSON.FeatureCollection, selected: string | null) {
  map.addSource("towers", { type: "geojson", data });
  map.addLayer({
    id: "towers",
    type: "fill-extrusion",
    source: "towers",
    minzoom: 12.5,
    paint: {
      // Drawn taller when zoomed out, so towers stand clear of the price pins. True to scale from zoom 15.5.
      "fill-extrusion-height": ["interpolate", ["linear"], ["zoom"], 13.5, ["*", 5, ["get", "height"]], 15.5, ["get", "height"]],
      "fill-extrusion-base": 0,
      "fill-extrusion-opacity": 0.92,
      "fill-extrusion-color": towerColor(selected),
    },
  });
}

export function towerColor(selected: string | null) {
  return ["case", ["==", ["get", "slug"], selected ?? ""], "#f4c430", "#2b4a40"] as unknown as string;
}
