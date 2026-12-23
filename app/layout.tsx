import type { Metadata, Viewport } from "next";
import { AuthProvider } from "@/components/Auth";
import { CompareProvider } from "@/components/Compare";
import { Header } from "@/components/Header";
import { Analytics } from "@/components/Analytics";
import { jsonLd, siteData } from "@/lib/seo";
import { fontClasses } from "./fonts";
import { ANALYTICS, SITE } from "@/lib/site";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(SITE.url),
  title: { default: `${SITE.name}: ${SITE.tagline.join(" ")}`, template: `%s | ${SITE.name}` },
  description: "Compare new housing projects in Panvel, Kharghar and Ulwe by all-in cost, possession date and distance to the station.",
  // The prototype carries sample data, so it stays out of search engines until launch.
  robots: SITE.live ? { index: true, follow: true, "max-image-preview": "large" } : { index: false, follow: false },
  // No title or image here: each page's own title is used, and app/opengraph-image.tsx is the picture.
  openGraph: { siteName: SITE.name, type: "website", locale: "en_IN" },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = { themeColor: "#10261f", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN" className={fontClasses}>
      {/* Phones subtract the banner's height from the map, so without the banner it is nothing. */}
      <body style={SITE.live ? ({ "--notice-h": "0px" } as React.CSSProperties) : undefined}>
        {siteData().map((d) => <script key={d["@type"]} type="application/ld+json" dangerouslySetInnerHTML={jsonLd(d)} />)}
        <AuthProvider>
          <CompareProvider>
            {/* The first thing Tab reaches: past the header and the notice, to the page itself. */}
            <a className="skip" href="#main">Skip to main content</a>
            <Header name={SITE.name} />
            {!SITE.live && (
              <aside aria-label="About this site">
                <p className="notice">
                  <span className="notice-short">Prototype. Projects and prices are sample data.</span>
                  <span className="notice-full">
                    Prototype with sample data. Project names, prices and registration numbers are invented. Stations, schools
                    and hospitals are real.
                  </span>
                </p>
              </aside>
            )}
            <div id="main" tabIndex={-1}>{children}</div>
          </CompareProvider>
        </AuthProvider>
        {ANALYTICS.on && <Analytics googleTag={ANALYTICS.googleTag} clarity={ANALYTICS.clarity} />}
      </body>
    </html>
  );
}
