"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { SaveButton } from "../_ui/SaveForm";

/**
 * Starts a run. While one is going, the page reads itself again every few seconds. `fallTo` is how many registrations the
 * refused extract had, for someone who may accept that.
 */
export function ImportButtons({ ready, running, fallTo = null }: { ready: boolean; running: boolean; fallTo?: number | null }) {
  const router = useRouter();
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => router.refresh(), 3000);
    return () => clearInterval(timer);
  }, [running, router]);

  if (!ready) return <p className="error">RERA_EXTRACT_DIR is not set on the server, so there is no extract to import.</p>;
  return (
    <>
      <div className="admin-actions">
        <SaveButton url="/api/admin/imports" body={{ dryRun: true }} label="Dry run" done="Started." quiet disabled={running} />
        <SaveButton url="/api/admin/imports" body={{ dryRun: false }} label="Run import" done="Started." disabled={running}
          ask="Import the extract now? Do a dry run first if you have not." />
        {fallTo !== null && (
          <SaveButton url="/api/admin/imports" body={{ dryRun: false, acceptFall: true, registrations: fallTo }} label={`Accept the fall to ${fallTo.toLocaleString("en-IN")} and import`} done="Started." quiet disabled={running}
            ask="Import although there are far fewer registrations than last time? Do this only if you have checked that the fall is real. Your name is recorded." />
        )}
      </div>
      {running && <p role="status">An import is running. This page updates by itself.</p>}
    </>
  );
}
