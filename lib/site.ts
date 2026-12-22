/** The name and contact details used across the site. */
export const SITE = {
  name: "NaviSpaces",
  /** Two lines. Shown in the footer, and joined into one for the browser tab title of the home page. */
  tagline: ["Explore Navi Mumbai. Discover New Possibilities.", "New Homes. New Offices. One Destination."],
  url: process.env.SITE_URL ?? "http://localhost:3000",
  /**
   * The launch switch, set by building with SITE_LIVE=1. While false every page is noindex, robots.txt closes the
   * site, the prototype banner shows, and /llms.txt, the sitemap index and IndexNow are off.
   */
  live: process.env.SITE_LIVE === "1",
  /**
   * The walkthrough made from a real developer's plans stays off the public site until permission is in writing.
   * Build with DEMO_WALKTHROUGHS=1 (staging) to show it. next.config.ts closes its file under /tours/ the same way.
   */
  showDemoWalkthroughs: process.env.DEMO_WALKTHROUGHS === "1",
  // Shown on every page once the agent registration is issued.
  agentRera: "MahaRERA agent registration: to be added",
  whatsapp: "", // sales number in international format, without +
};

/**
 * The owner's choice: may companies copy the site to train AI models? False closes robots.txt to those crawlers.
 * It does not affect search engines, or assistants that look a page up to answer a question. One exception:
 * Google-Extended also decides whether Gemini may use the pages as a source. Google Search is not affected.
 */
export const ALLOW_TRAINING_CRAWLERS: boolean = false;

/**
 * Visitor analytics. The ids are public: they appear in every page.
 * Loaded only by a build made for the live address, so local and staging visits are not counted.
 */
export const ANALYTICS = {
  on: SITE.url === "https://navispaces.com",
  googleTag: "GTM-5T46S9PC", // Google tag; sends to Analytics property G-9BB79ERZ94
  clarity: "zx8h3yjv3q",
};
