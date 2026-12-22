import type { Metadata, MetadataRoute } from "next";
import { listNames } from "./compare";
import { MIN_PROJECTS, NO_FILTER, PAGE_FILTERS, pageHref, stateFor } from "./filters";
import { day, month, price } from "./format";
import { ALLOW_TRAINING_CRAWLERS, SITE } from "./site";
import type { Card, Project } from "./types";

export function jsonLd(data: unknown): { __html: string } {
  return { __html: JSON.stringify(data).replace(/</g, "\\u003c") };
}

const absolute = (path: string) => `${SITE.url}${path}`;

// Structured data.

export function breadcrumbs(items: { name: string; path: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((it, i) => ({ "@type": "ListItem", position: i + 1, name: it.name, item: absolute(it.path) })),
  };
}

/** Who runs the site, on every page. The agent registration joins it once there is a real number. */
export function siteData() {
  const organization = `${SITE.url}/#organization`;
  return [
    {
      "@context": "https://schema.org",
      "@type": "Organization",
      "@id": organization,
      name: SITE.name,
      url: absolute("/"),
      logo: absolute("/brand/logo.png"),
    },
    {
      "@context": "https://schema.org",
      "@type": "WebSite",
      "@id": `${SITE.url}/#website`,
      name: SITE.name,
      url: absolute("/"),
      inLanguage: "en-IN",
      publisher: { "@id": organization },
    },
  ];
}

/**
 * The page, and the building it is about. The page carries the date and the prices, because schema.org gives a
 * building neither. It has no word for a possession date either, so that goes in as a named property.
 */
export function projectData(p: Project, c: Card) {
  const url = absolute(`/projects/${p.slug}`);
  const numbers = p.phases.flatMap((h) => (h.reraNo ? [h.reraNo] : []));
  return {
    "@context": "https://schema.org",
    "@type": c.priceMin !== null ? "RealEstateListing" : "WebPage",
    "@id": url,
    url,
    name: `${p.name}, ${p.nodeName}`,
    dateModified: p.updatedAt,
    isPartOf: { "@id": `${SITE.url}/#website` },
    ...(c.priceMin !== null && {
      offers: { "@type": "AggregateOffer", priceCurrency: "INR", lowPrice: c.priceMin, highPrice: c.priceMax, offerCount: p.configs.length },
    }),
    mainEntity: {
      "@type": "ApartmentComplex",
      name: p.name,
      url,
      address: { "@type": "PostalAddress", addressLocality: p.nodeName, addressRegion: "Maharashtra", addressCountry: "IN" },
      geo: { "@type": "GeoCoordinates", latitude: p.lat, longitude: p.lon },
      identifier: numbers.map((value) => ({ "@type": "PropertyValue", propertyID: "MahaRERA registration number", value })),
      ...(p.units > 0 && { numberOfAccommodationUnits: p.units }),
      ...(p.possession && { additionalProperty: [{ "@type": "PropertyValue", name: "Possession date", value: p.possession }] }),
    },
  };
}

// Titles and descriptions, in the formats of the SEO roadmap. Every number comes from the catalogue.

/** "₹62 Lakh": people type the word into a search engine, not the letter. */
const inWords = (n: number) => price(n).replace(/ L$/, " Lakh").replace(/ Cr$/, " Crore");

/** "1, 2 and 3 BHK", with a 0 read as a studio. */
export function flatsText(bhks: number[]): string {
  const rooms = bhks.filter((b) => b > 0).map(String);
  const words = rooms.length ? `${listNames(rooms)} BHK` : "";
  return bhks.includes(0) ? (words ? `studio and ${words}` : "studio") : words;
}

export function projectMeta(p: Project, c: Card): Metadata {
  const from = c.priceMin === null ? "" : `from ${price(c.priceMin)}`;
  const parts = [
    from ? "Price" : "MahaRERA Record",
    p.media.some((m) => m.kind === "plan") && "Floor Plans",
    p.status === "ready" ? "Ready to Move" : p.possession && `Possession ${month(p.possession)}`,
  ].filter(Boolean);
  const what = [c.bhks.length > 0 && flatsText(c.bhks), from].filter(Boolean).join(" ");
  return {
    title: `${p.name}, ${p.nodeName}: ${parts.join(", ")}`,
    description:
      `${p.name}${p.developer ? ` by ${p.developer}` : ""}${what ? `: ${what}` : ` in ${p.nodeName}, Navi Mumbai`}. ` +
      (from
        ? `Full cost breakdown${p.priceHistory.length ? ", price history" : ""} and MahaRERA details.`
        : `Registration details, possession and nearby stations. MahaRERA record read ${day(p.lastChecked)}.`),
    alternates: { canonical: `/projects/${p.slug}` },
  };
}

/** For a page worth reading but not worth finding. Before launch it adds nothing: the layout closes every page. */
export const noindex = (): Pick<Metadata, "robots"> => (SITE.live ? { robots: { index: false, follow: true } } : {});

export interface ListingInfo {
  node: { name: string };
  filter?: string;
  shown: Card[];
  path: string;
  page: number;
}

/** "Ready to move flats" -> "Ready to Move Flats". */
const capitals = (s: string) => s.split(" ").map((w) => (w === "to" ? w : w[0].toUpperCase() + w.slice(1))).join(" ");

export function listingMeta(l: ListingInfo, projects: Project[]): Metadata {
  const count = l.shown.length;
  const label = l.filter ? PAGE_FILTERS[l.filter].label : "New projects";
  // Only the flats the page is about: the cheapest 2 BHK, not the cheapest flat in a project that has one.
  const want = l.filter ? stateFor("", l.filter) : NO_FILTER;
  const slugs = new Set(l.shown.map((c) => c.slug));
  const priced = projects
    .filter((p) => slugs.has(p.slug))
    .map((p) => ({
      checked: p.lastChecked,
      prices: p.configs.filter((f) => (!want.bhk || f.bhk === want.bhk) && (!want.budget || f.price <= want.budget)).map((f) => f.price),
    }))
    .filter((p) => p.prices.length > 0);
  const prices = priced.flatMap((p) => p.prices);
  const low = Math.min(...prices), high = Math.max(...prices);
  const dates = priced.map((p) => p.checked).sort();
  const plural = count === 1 ? "project" : "projects";
  const ofProjects = label.endsWith("projects");
  const small = label[0].toLowerCase() + label.slice(1);
  const which = !l.filter ? plural : ofProjects ? small.replace(/projects$/, plural) : `${plural} with ${small}`;
  return {
    title:
      `${capitals(label)} in ${l.node.name}` +
      (count ? `: ${count}${ofProjects ? "" : ` ${capitals(plural)}`}${prices.length ? ` from ${inWords(low)}` : ""}` : "") +
      (l.page > 1 ? `, Page ${l.page}` : ""),
    description: count
      ? `${count} registered ${which} in ${l.node.name}, Navi Mumbai${prices.length ? `, ${low === high ? inWords(low) : `${inWords(low)} to ${inWords(high)}`}` : ""}. ` +
        (prices.length
          // With different dates, the oldest is the one that holds for every price.
          ? `Prices checked ${dates[0] === dates.at(-1) ? "" : "since "}${day(dates[0])}. Compare cost, carpet area and possession.`
          : "Compare developer, possession and distance to the station.")
      : `No projects are listed in ${l.node.name}, Navi Mumbai yet.`,
    alternates: { canonical: pageHref(l.path, l.page) },
    ...((count === 0 || l.page > 1 || (l.filter && count < MIN_PROJECTS)) && noindex()),
  };
}

// robots.txt at launch.

/** Search engines, and assistants that look pages up to answer a question. They see what a visitor sees. */
export const SEARCH_CRAWLERS = [
  "Googlebot", "Bingbot", "DuckDuckBot", "Applebot",
  "OAI-SearchBot", "ChatGPT-User", "PerplexityBot", "Perplexity-User", "Claude-SearchBot", "Claude-User",
  "DuckAssistBot", "MistralAI-User",
];

/** Crawlers, or names a crawler checks for, that collect pages to train models. */
export const TRAINING_CRAWLERS = ["GPTBot", "ClaudeBot", "Google-Extended", "Applebot-Extended", "CCBot", "meta-externalagent", "Bytespider"];

/**
 * The filters and the map keep their state in the page, not in its address. These rules are for links other people
 * make, and for the day that changes. `page` is not here: lists are read through it.
 */
const STATE_PARAMS = [...Object.keys(NO_FILTER), "sort", "lat", "lon", "lng", "zoom", "bounds"];
/** "/compare?" is any choice of projects. The chosen pairs live under /compare/ and stay open. */
const CLOSED = ["/desk", "/admin", "/api/", "/search", "/compare?", ...STATE_PARAMS.flatMap((k) => [`/*?${k}=`, `/*&${k}=`])];

export function launchRobots(allowTraining = ALLOW_TRAINING_CRAWLERS): MetadataRoute.Robots {
  // A crawler reads only the group that names it, so each group repeats the closed addresses.
  const open = { allow: "/", disallow: CLOSED };
  return {
    rules: [
      { userAgent: "*", ...open },
      { userAgent: SEARCH_CRAWLERS, ...open },
      { userAgent: TRAINING_CRAWLERS, ...(allowTraining ? open : { disallow: "/" }) },
    ],
    sitemap: absolute("/sitemap-index.xml"),
  };
}
