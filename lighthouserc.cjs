// The mobile speed budget. Run it with: node --experimental-strip-types scripts/speed-check.mjs
// Lighthouse's default settings are a mid-range phone on a slow connection.
const BASE = "http://localhost:3250";

// The middle of three runs is judged, because one run on a busy machine can be far off.
const score = (minScore) => ["error", { minScore, aggregationMethod: "median" }];
const max = (maxNumericValue) => ["error", { maxNumericValue, aggregationMethod: "median" }];
/** JavaScript sent, in bytes. It was about 450,000 on every page when the budget was set. */
const js = max(490_000);
const shift = max(0.1);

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
        // The plan's line: a project page scores 90 or better on a phone.
        page("/projects/", { "categories:performance": score(0.9), "largest-contentful-paint": max(3800) }),
        // The other two are held a little under what they measured, so that they cannot get worse.
        // The home page is below the plan's mark: its largest element is drawn only once the map is ready.
        page("/navi-mumbai/", { "categories:performance": score(0.8), "largest-contentful-paint": max(3800) }),
        page(`:3250/$`, { "categories:performance": score(0.45), "largest-contentful-paint": max(9500) }),
      ],
    },
    upload: { target: "filesystem", outputDir: ".lighthouseci/reports" },
  },
};
