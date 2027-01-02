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
      {/* Phones subtract a site-wide notice's height from the map. There is none now, so it is nothing. */}
      <body style={{ "--notice-h": "0px" } as React.CSSProperties}>
        {siteData().map((d) => <script key={d["@type"]} type="application/ld+json" dangerouslySetInnerHTML={jsonLd(d)} />)}
        <AuthProvider>
          <CompareProvider>
            {/* The first thing Tab reaches: past the header, to the page itself. */}
            <a className="skip" href="#main">Skip to main content</a>
            <Header name={SITE.name} />
            <div id="main" tabIndex={-1}>{children}</div>
          </CompareProvider>
        </AuthProvider>
        {ANALYTICS.on && <Analytics googleTag={ANALYTICS.googleTag} clarity={ANALYTICS.clarity} />}
      </body>
    </html>
  );
}
