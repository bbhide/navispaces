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
