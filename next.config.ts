import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_SERVER } from "next/constants";

/** Where uploaded pictures are served from when R2 is used, or nothing if unset or not a web address. */
function mediaOrigin(): string {
  try {
    const url = new URL(process.env.R2_PUBLIC_URL ?? "");
    return url.protocol === "https:" || url.protocol === "http:" ? ` ${url.origin}` : "";
  } catch {
    return "";
  }
}

/**
 * Report-only for now: browsers log what it would block and block nothing.
 * Inline scripts are allowed because Next writes some into every page. The stricter way, a nonce, has to be new
 * on each request, which would stop pages being built ahead and cached. So this limits where scripts load from
 * and where data goes, and does not stop an injected inline script.
 */
function contentSecurityPolicy(dev: boolean): string {
  const turnstile = "https://challenges.cloudflare.com";
  const google = "https://www.googletagmanager.com https://*.google-analytics.com";
  // Clarity's own guide asks for c.bing.com, which its image beacon passes through.
  const clarity = "https://*.clarity.ms https://c.bing.com";
  const map = "https://tiles.openfreemap.org";
  return [
    "default-src 'self'",
    // React uses eval in development only.
    `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""} https://www.googletagmanager.com https://*.clarity.ms ${turnstile}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' blob: data: ${map} ${google} ${clarity}${mediaOrigin()}`,
    "font-src 'self'",
    `connect-src 'self' ${map} ${google} https://*.analytics.google.com ${clarity}`,
    "worker-src 'self' blob:",
    // blob: is the furnished walkthrough, which is downloaded first and then opened.
    `frame-src 'self' blob: ${turnstile}`,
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
  return {
    // A build folder of its own, so the browser tests never touch the build in .next. Keep it inside the project.
    // Next writes the folder's name into the TypeScript settings, so those can be a separate file too.
    ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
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
    env: {
      ...(process.env.SITE_URL ? { SITE_URL: process.env.SITE_URL } : {}),
      ...(process.env.SITE_LIVE ? { SITE_LIVE: process.env.SITE_LIVE } : {}),
      ...(process.env.DEMO_WALKTHROUGHS ? { DEMO_WALKTHROUGHS: process.env.DEMO_WALKTHROUGHS } : {}),
    },
    // ?page=2 on a list is served by its own cached page, so the plain address stays cacheable.
    async rewrites() {
      const has = [{ type: "query" as const, key: "page", value: "(?<page>[2-9]|[1-9]\\d+)" }];
      return {
        beforeFiles: [
          // The walkthrough files are in public/, which no page guards. Without the switch they are not there.
          ...(process.env.DEMO_WALKTHROUGHS === "1" ? [] : [{ source: "/tours/:path*", destination: "/withheld" }]),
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
            { key: "Content-Security-Policy-Report-Only", value: contentSecurityPolicy(phase === PHASE_DEVELOPMENT_SERVER) },
            // Full screen and motion sensors stay at their default: the walkthroughs use them.
            { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()" },
          ],
        },
      ];
    },
  };
}
