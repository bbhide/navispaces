import type { Metadata, Viewport } from "next";
import { Archivo } from "next/font/google";
import { AuthProvider } from "@/components/Auth";
import { CompareProvider } from "@/components/Compare";
import { Header } from "@/components/Header";
import { Analytics } from "@/components/Analytics";
import { ANALYTICS, SITE } from "@/lib/site";
import "./globals.css";

const archivo = Archivo({ subsets: ["latin"], axes: ["wdth"], variable: "--font-archivo", display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL(SITE.url),
  title: { default: `${SITE.name}: ${SITE.tagline.join(" ")}`, template: `%s | ${SITE.name}` },
  description: "Compare new housing projects in Panvel, Kharghar and Ulwe by all-in cost, possession date and distance to the station.",
  // The prototype carries sample data, so it stays out of search engines.
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#10261f", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN" className={archivo.variable}>
      <body>
        <AuthProvider>
          <CompareProvider>
            <Header name={SITE.name} />
            <p className="notice">
              <span className="notice-short">Prototype. Projects and prices are sample data.</span>
              <span className="notice-full">
                Prototype with sample data. Project names, prices and registration numbers are invented. Stations, schools
                and hospitals are real.
              </span>
            </p>
            {children}
          </CompareProvider>
        </AuthProvider>
        {ANALYTICS.on && <Analytics googleTag={ANALYTICS.googleTag} clarity={ANALYTICS.clarity} />}
      </body>
    </html>
  );
}
