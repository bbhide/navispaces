import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD, PHASE_PRODUCTION_SERVER } from "next/constants";

/** Where uploaded pictures are served from when R2 is used, or nothing if unset or not a web address. */
function mediaOrigin(): string {
  try {
    const url = new URL(process.env.R2_PUBLIC_URL ?? "");
    return url.protocol === "https:" || url.protocol === "http:" ? ` ${url.origin}` : "";
  } catch {
    return "";
  }
}

/** Facts from the client, shown on the pages. lib/site.ts says what each is. */
const BUILD_FACTS = [
  "AGENT_RERA_NUMBER", "LEGAL_ENTITY_NAME", "REGISTERED_ADDRESS", "GRIEVANCE_OFFICER", "GRIEVANCE_EMAIL", "COMMISSION_DISCLOSURE",
  "SMS_PROVIDER_NAME", "WHATSAPP_PROVIDER_NAME", "CRM_PROVIDER_NAME", "WHATSAPP_SALES_NUMBER", "LEGAL_APPROVED", "RATES_CONFIRMED_ON",
];

/** What the law wants on an open site. deploy/update.sh asks for the same ones before it builds. */
const REQUIRED_WHEN_LIVE = ["AGENT_RERA_NUMBER", "LEGAL_ENTITY_NAME", "GRIEVANCE_OFFICER", "GRIEVANCE_EMAIL"];

/**
 * Sent report-only unless the build has CSP_ENFORCE=1: browsers then log what it would block and block nothing.
 * Inline scripts are allowed because Next writes some into every page. The stricter way, a nonce, has to be new
 * on each request, which would stop pages being built ahead and cached. So this limits where scripts load from
 * and where data goes, and does not stop an injected inline script.
 */
function contentSecurityPolicy(dev: boolean): string {
  const turnstile = "https://challenges.cloudflare.com";
  // Google's own guide, for the tag, Analytics and Ads: developers.google.com/tag-platform/security/guides/csp.
  // It wants every Google country address named. Only India's is here, so a beacon to another one is dropped.
  const tag = "https://www.googletagmanager.com";
  const google = `${tag} https://*.google-analytics.com https://*.google.com https://*.google.co.in https://*.g.doubleclick.net https://www.googleadservices.com https://pagead2.googlesyndication.com`;
  // Clarity's own guide asks for c.bing.com, which its image beacon passes through.
  const clarity = "https://*.clarity.ms https://c.bing.com";
  const map = "https://tiles.openfreemap.org";
  return [
    "default-src 'self'",
    // React uses eval in development only.
    `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""} ${tag} https://www.googleadservices.com https://www.google.com https://*.clarity.ms ${turnstile}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' blob: data: ${map} ${google} ${clarity}${mediaOrigin()}`,
    "font-src 'self'",
    `connect-src 'self' ${map} ${google} https://ad.doubleclick.net ${clarity}`,
    "worker-src 'self' blob:",
    // blob: is the furnished walkthrough, which is downloaded first and then opened.
    `frame-src 'self' blob: ${tag} ${turnstile}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
  ].join("; ");
}

export default function config(phase: string): NextConfig {
  // Stop here rather than at the first sign-in. The build does not need the key, so it is not asked for there.
  if (phase === PHASE_PRODUCTION_SERVER && !process.env.OTP_KEY) {
    throw new Error("OTP_KEY is not set. Sign-in codes are hashed with it. Make one with: openssl rand -hex 32");
  }
  if (phase === PHASE_PRODUCTION_BUILD && process.env.SITE_LIVE === "1") {
    const missing = REQUIRED_WHEN_LIVE.filter((name) => !process.env[name]?.trim());
    if (missing.length) throw new Error(`SITE_LIVE=1 opens the site to the public, and the law requires facts that are not set: ${missing.join(", ")}`);
  }
  return {
    // A build folder of its own, so the browser tests never touch the build in .next. Keep it inside the project.
    // Next writes the folder's name into the TypeScript settings, so those can be a separate file too.
    ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
    // On the server each release sits in a folder below one that also holds a lockfile, and Next would otherwise
    // take that outer folder as the project. Builds and the server always start in the project's own folder.
    turbopack: { root: process.cwd() },
    ...(process.env.NEXT_TSCONFIG ? { typescript: { tsconfigPath: process.env.NEXT_TSCONFIG } } : {}),
    // Cache Components is left off on purpose: with it, an address that is not in the catalogue streams a
    // "not found" page with status 200. This site needs a real 404 there. Catalogue pages call notFound() before
    // anything is sent; the walkthrough pages use `dynamicParams = false`.
    // PGlite ships WASM and must not be bundled into the server build.
    serverExternalPackages: ["@electric-sql/pglite"],
    poweredByHeader: false,
    // SITE_URL is set for the build only. Writing it into the bundle gives the running server the same value;
    // the check that a request came from our own pages depends on it.
    // SITE_LIVE is the launch switch (lib/site.ts). It is inlined for the same reason: pages rendered after the
    // build must agree with the pages built ahead.
    env: Object.fromEntries(
      ["SITE_URL", "SITE_LIVE", "DEMO_WALKTHROUGHS", ...BUILD_FACTS].flatMap((name) => (process.env[name] ? [[name, process.env[name]]] : []))),
    // ?page=2 on a list is served by its own cached page, so the plain address stays cacheable.
    async rewrites() {
      const has = [{ type: "query" as const, key: "page", value: "(?<page>[2-9]|[1-9]\\d+)" }];
      return {
        beforeFiles: [
          // The walkthrough files are in public/, which no page guards. They follow the rule in lib/site.ts
          // (showDemoWalkthroughs): there on a demo, gone from a live build unless it asks for them.
          ...(process.env.DEMO_WALKTHROUGHS === "1" || (process.env.DEMO_WALKTHROUGHS !== "0" && process.env.SITE_LIVE !== "1")
            ? []
            : [{ source: "/tours/:path*", destination: "/withheld" }]),
          { source: "/navi-mumbai/:node", has, destination: "/navi-mumbai/:node/page/:page" },
          { source: "/navi-mumbai/:node/:filter", has, destination: "/navi-mumbai/:node/:filter/page/:page" },
        ],
        afterFiles: [],
        fallback: [],
      };
    },
    async headers() {
      return [
        {
          source: "/:path*",
          headers: [
            { key: process.env.CSP_ENFORCE === "1" ? "Content-Security-Policy" : "Content-Security-Policy-Report-Only", value: contentSecurityPolicy(phase === PHASE_DEVELOPMENT_SERVER) },
            // Full screen and motion sensors stay at their default: the walkthroughs use them.
            { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()" },
          ],
        },
      ];
    },
  };
}
