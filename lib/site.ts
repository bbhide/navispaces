/** The name and contact details used across the site. */
export const SITE = {
  name: "NaviSpaces",
  /** Two lines. Shown in the footer, and joined into one for the browser tab title of the home page. */
  tagline: ["Explore Navi Mumbai. Discover New Possibilities.", "New Homes. New Offices. One Destination."],
  url: process.env.SITE_URL ?? "http://localhost:3000",
  // Shown on every page once the agent registration is issued.
  agentRera: "MahaRERA agent registration: to be added",
  whatsapp: "", // sales number in international format, without +
};

/**
 * Visitor analytics. The ids are public: they appear in every page.
 * Loaded only by a build made for the live address, so local and staging visits are not counted.
 */
export const ANALYTICS = {
  on: SITE.url === "https://navispaces.com",
  googleTag: "GTM-5T46S9PC", // Google tag; sends to Analytics property G-9BB79ERZ94
  clarity: "zx8h3yjv3q",
};
