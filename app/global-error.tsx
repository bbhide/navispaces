"use client";

import { Archivo } from "next/font/google";
import { useEffect } from "react";
import { sendError } from "@/lib/report-client";
import "./globals.css";

// Takes the place of the root layout when that is what failed, so it brings its own styles and font.
const archivo = Archivo({ subsets: ["latin"], axes: ["wdth"], variable: "--font-archivo", display: "swap" });

export default function GlobalError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    if (!error.digest) sendError(error);
  }, [error]);

  return (
    <html lang="en-IN" className={archivo.variable}>
      <body>
        <title>Something went wrong</title>
        <main className="page">
          <h1>Something went wrong</h1>
          <p style={{ marginTop: "1rem" }}>This page could not be shown. Please try again.</p>
          <button type="button" className="btn" style={{ marginTop: "1rem" }} onClick={() => retry()}>Try again</button>
        </main>
      </body>
    </html>
  );
}
