"use client";

import Link from "next/link";
import { useEffect } from "react";
import { sendError } from "@/lib/report-client";

export default function Error({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  // An error with a digest happened on the server and is already logged there.
  useEffect(() => {
    if (!error.digest) sendError(error);
  }, [error]);

  return (
    <main className="page">
      <h1>Something went wrong</h1>
      <p style={{ marginTop: "1rem" }}>This page could not be shown. Please try again.</p>
      <p style={{ marginTop: "1rem", display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
        <button type="button" className="btn" onClick={() => retry()}>Try again</button>
        <Link className="btn btn-quiet" href="/">Go to the map</Link>
      </p>
    </main>
  );
}
