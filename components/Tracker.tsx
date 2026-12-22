"use client";

import { useEffect } from "react";
import { track } from "@/lib/track";

/** Records that a project was opened, and again if it stays on screen for a minute. */
export function Tracker({ slug }: { slug: string }) {
  useEffect(() => {
    track("project_view", slug);
    let seen = 0;
    const tick = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      seen += 5;
      if (seen >= 60) {
        track("long_view", slug);
        clearInterval(tick);
      }
    }, 5000);
    return () => clearInterval(tick);
  }, [slug]);
  return null;
}

export function TrackOnce({ type, slug, meta }: { type: string; slug?: string; meta?: Record<string, unknown> }) {
  const key = JSON.stringify(meta ?? null);
  useEffect(() => {
    track(type, slug, meta);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, slug, key]);
  return null;
}
