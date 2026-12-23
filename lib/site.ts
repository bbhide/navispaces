/*
 * Facts only the client can give. Each is a setting read by the build (/etc/navispaces-deploy.env on the server), and
 * this is the only place the code reads it. While one is missing, the pages say so. BUILD_FACTS in next.config.ts and
 * FACTS in deploy/update.sh list the same names; tests/unit/site-facts.test.ts holds the three together.
 * Each name is written out in full because the build replaces it with its value, in the browser's files too.
 */
const given = (v: string | undefined): string | null => v?.trim() || null;

/** Throws, and so stops the build, on anything but a real date: a page would show "Invalid Date". */
function givenDate(name: string, v: string | undefined): string | null {
  const text = given(v);
  if (text === null) return null;
  const at = new Date(`${text}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || Number.isNaN(at.getTime()) || at.toISOString().slice(0, 10) !== text)
    throw new Error(`${name} must be a date written YYYY-MM-DD.`);
  return text;
}

const agentNumber = given(process.env.AGENT_RERA_NUMBER);

export const COMPANY = {
  legalName: given(process.env.LEGAL_ENTITY_NAME) ?? "[legal entity name to be confirmed]",
  address: given(process.env.REGISTERED_ADDRESS) ?? "[registered address to be confirmed]",
  grievanceOfficer: given(process.env.GRIEVANCE_OFFICER) ?? "[name to be confirmed]",
  grievanceEmail: given(process.env.GRIEVANCE_EMAIL) ?? "[email to be confirmed]",
  /** What the company earns from developers, as a sentence for the About page. */
  commission: given(process.env.COMMISSION_DISCLOSURE) ?? "Other commission or fees from developers: [to be confirmed].",
  smsProvider: given(process.env.SMS_PROVIDER_NAME) ?? "[to be confirmed]",
  whatsappProvider: given(process.env.WHATSAPP_PROVIDER_NAME) ?? "[to be confirmed]",
  /** The CRM that receives the numbers of buyers who agreed to be contacted. Null: the notice does not mention one. */
  crmProvider: given(process.env.CRM_PROVIDER_NAME),
  /** LEGAL_APPROVED=1 once a lawyer has approved the privacy notice and the terms. Takes "Draft" off both. */
  legalApproved: process.env.LEGAL_APPROVED === "1",
};

/** The day (YYYY-MM-DD) an accountant signed off the rates in lib/cost.ts. Null until one has. */
export const RATES_CONFIRMED_ON: string | null = givenDate("RATES_CONFIRMED_ON", process.env.RATES_CONFIRMED_ON);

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
   * The walkthrough made from a real developer's plans. While the site is a demo (not built with SITE_LIVE=1) it is
   * there, reachable by its link only, to show to developers: the owner's decision of 23 December 2026. A live build
   * leaves it out until permission is in writing, unless it is built with DEMO_WALKTHROUGHS=1. DEMO_WALKTHROUGHS=0
   * hides it on a demo too. next.config.ts closes its file under /tours/ by the same rule.
   */
  showDemoWalkthroughs:
    process.env.DEMO_WALKTHROUGHS === "1" || (process.env.DEMO_WALKTHROUGHS !== "0" && process.env.SITE_LIVE !== "1"),
  /** The agent registration number, or null until it is issued and set. */
  agentNumber,
  /** Shown at the foot of every page. */
  agentRera: `MahaRERA agent registration: ${agentNumber ?? "to be added"}`,
  /** Sales number in international format, digits only. Empty: the button records the request and opens no chat. */
  whatsapp: (process.env.WHATSAPP_SALES_NUMBER ?? "").replace(/\D/g, ""),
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
