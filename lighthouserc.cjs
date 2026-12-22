// The mobile speed budget. Run it with: node --experimental-strip-types scripts/speed-check.mjs
// Lighthouse's default settings are a mid-range phone on a slow connection.
const BASE = "http://localhost:3250";

// The middle of three runs is judged, because one run on a busy machine can be far off.
const score = (minScore) => ["error", { minScore, aggregationMethod: "median" }];
const max = (maxNumericValue) => ["error", { maxNumericValue, aggregationMethod: "median" }];
/** JavaScript sent, in bytes, on pages with a map on the first screen: about 455,000 when the budget was set. */
const js = max(490_000);
const shift = max(0.05);

const page = (pattern, assertions) => ({
  matchingUrlPattern: pattern,
  assertions: { "resource-summary:script:size": js, "cumulative-layout-shift": shift, ...assertions },
});

module.exports = {
  ci: {
    collect: {
      url: [`${BASE}/`, `${BASE}/navi-mumbai/panvel`, `${BASE}/projects/karnala-heights-panvel`],
      numberOfRuns: 3,
      settings: { chromeFlags: "--headless=new --no-sandbox" },
    },
    assert: {
      assertMatrix: [
        // All three are held a little under what they measured (scores 0.96 to 0.97, largest paint 2.6 to 2.8 s),
        // so they cannot get worse unnoticed. The plan's line is 0.90 for a project page on a phone.
        // A project page's map is further down, so it sends no map library at first: about 182,000 bytes of script.
        page("/projects/", { "categories:performance": score(0.93), "largest-contentful-paint": max(3300), "resource-summary:script:size": max(210_000) }),
        page("/navi-mumbai/", { "categories:performance": score(0.92), "largest-contentful-paint": max(3300) }),
        page(`:3250/$`, { "categories:performance": score(0.9), "largest-contentful-paint": max(3300) }),
      ],
    },
    upload: { target: "filesystem", outputDir: ".lighthouseci/reports" },
  },
};
