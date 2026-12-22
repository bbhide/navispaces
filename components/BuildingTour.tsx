"use client";

import dynamic from "next/dynamic";

/** Its own chunk, so project pages without a paid tour do not download any of the explorer. */
export const BuildingTour = dynamic(() => import("./BuildingExplorer").then((m) => m.BuildingExplorer));
