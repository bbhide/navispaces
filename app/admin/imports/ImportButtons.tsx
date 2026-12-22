"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { SaveButton } from "../_ui/SaveForm";

/** Starts a run. While one is going, the page reads itself again every few seconds. */
export function ImportButtons({ ready, running }: { ready: boolean; running: boolean }) {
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
      </div>
      {running && <p role="status">An import is running. This page updates by itself.</p>}
    </>
  );
}
