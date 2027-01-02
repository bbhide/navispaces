import { expect, test, type Page } from "@playwright/test";

// The production build: first as it is before launch, then with SITE_LIVE=1.

const PAGES: [name: string, path: string, heading: string | RegExp][] = [
  ["home", "/", /^New flats in/],
  ["area", "/navi-mumbai/kharghar", /Kharghar/],
  ["filtered area", "/navi-mumbai/kharghar/2-bhk", /2 BHK.*Kharghar/],
  ["second page of an area", "/navi-mumbai/panvel?page=2", /Panvel/],
  ["project", "/projects/hillcrest-kharghar", "Hillcrest"],
  ["compare", "/compare?p=hillcrest-kharghar,karnala-heights-panvel", "Compare projects"],
  ["compare, from a form", "/compare?p=hillcrest-kharghar&p=karnala-heights-panvel", "Compare projects"],
  ["hub", "/navi-mumbai", "Property in Navi Mumbai"],
  ["rates", "/navi-mumbai/kharghar/property-rates", "Kharghar property rates"],
  ["station", "/navi-mumbai/near/central-park-station", "Flats near Central Park station"],
  ["developer", "/developers/northbay-developers", "Northbay Developers projects in Navi Mumbai"],
  ["area comparison", "/compare/kharghar-vs-panvel", "Kharghar vs Panvel"],
  ["calculator", "/tools/stamp-duty-calculator-maharashtra", "Stamp duty calculator, Maharashtra"],
  ["rate data", "/data", "Navi Mumbai property rate data"],
  ["guides", "/guides", /./],
  ["saved", "/saved", "Saved projects"],
  ["privacy", "/privacy", "Privacy notice"],
  ["terms", "/terms", "Terms of use"],
  ["about", "/about", /./],
  ["method", "/method", "How all-in cost is worked out"],
];

/** Collects what goes wrong in the page itself. A map tile that does not arrive is the network's fault, not ours. */
function watch(page: Page): string[] {
  const wrong: string[] = [];
  page.on("pageerror", (e) => wrong.push(e.message));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const from = m.location().url;
    if (from.includes("openfreemap.org") || m.text().includes("openfreemap.org")) return;
    // Chrome reports this at error level on some versions: it names a feature it has not got.
    if (m.text().includes("Unrecognized feature")) return;
    wrong.push(`${m.text()} (${from})`);
  });
  return wrong;
}
const robotsOf = (page: Page) => page.locator('meta[name="robots"]').getAttribute("content");

test.describe("before launch", () => {
  for (const [name, path, heading] of PAGES) {
    test(`${name} page opens, fits a phone and is closed to search engines`, async ({ page }) => {
      const wrong = watch(page);
      const res = await page.goto(path);
      expect(res?.status()).toBe(200);
      await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
      await expect(page.locator("p.notice:not(.notice-own)")).toHaveCount(0); // the banner about sample data is gone
      expect(await robotsOf(page)).toContain("noindex");
      await page.setViewportSize({ width: 390, height: 844 });
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
      expect(wrong).toEqual([]);
    });
  }

  test("the shared styles do not reach into the information pages", async ({ page, isMobile }) => {
    test.skip(isMobile, "It measures a table on a wide screen.");
    // Two files once used one class name, and every heading and table became a cell of a grid.
    await page.goto("/navi-mumbai");
    expect(await page.locator("main").evaluate((e) => getComputedStyle(e).display)).toBe("block");
    const table = await page.locator("main table").first().boundingBox();
    expect(table!.width).toBeGreaterThan(900);
  });

  for (const path of ["/projects/no-such-project", "/navi-mumbai/no-such-area", "/navi-mumbai/panvel?page=99", "/navi-mumbai/kharghar/ready-to-move", "/navi-mumbai/near/no-such-station", "/developers/nobody"]) {
    test(`${path} is a real 404`, async ({ page }) => {
      const res = await page.goto(path);
      expect(res?.status()).toBe(404);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(page.getByRole("banner").getByRole("link").first()).toBeVisible();
    });
  }

  test("an old address redirects for good", async ({ request }) => {
    const res = await request.get("/projects/old-address-kharghar", { maxRedirects: 0 });
    expect(res.status()).toBe(308);
    expect(res.headers().location).toMatch(/\/projects\/hillcrest-kharghar$/);
  });

  test("robots.txt closes everything, and the launch files are not there", async ({ request }) => {
    expect((await (await request.get("/robots.txt")).text()).trim()).toMatch(/^User-Agent: \*\s+Disallow: \/$/i);
    expect((await request.get("/sitemap-index.xml")).status()).toBe(404);
    expect((await request.get("/llms.txt")).status()).toBe(404);
  });

  test("the security headers the app sends are there", async ({ request }) => {
    // nginx adds the others (deploy/nginx.conf), and scripts/check-release.sh looks for those.
    const h = (await request.get("/")).headers();
    expect(h["content-security-policy-report-only"]).toContain("default-src 'self'");
    expect(h["permissions-policy"]).toBeTruthy();
    expect(h["x-powered-by"]).toBeUndefined();
  });

  test("the health check tells outsiders only that the site works", async ({ request }) => {
    const res = await request.get("/api/health", { headers: { "x-forwarded-for": "203.0.113.9" } });
    expect(await res.json()).toEqual({ ok: true });
  });

  test("the sign-in code is not on screen, and staff pages are shut", async ({ page, request, baseURL }) => {
    const res = await request.post("/api/otp/request", { data: { phone: "9000011111" }, headers: { origin: baseURL! } });
    expect(res.ok()).toBe(false);
    expect(await res.text()).not.toMatch(/demoCode|\d{6}/);
    for (const path of ["/desk", "/admin/projects"]) {
      await page.goto(path);
      await expect(page.getByRole("button", { name: "Staff sign in" })).toBeVisible();
      expect(await robotsOf(page)).toContain("noindex");
    }
  });
});

test("staff sign-in on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin");
  const password = page.getByLabel("Password");
  await expect(page.getByRole("button", { name: "Staff sign in" })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0); // none of the public header
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await password.fill("a wrong one");
  await expect(password).toHaveAttribute("type", "password");
  await page.getByRole("button", { name: "Show" }).click();
  await expect(password).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Hide" }).click();
  await expect(password).toHaveAttribute("type", "password");
  await password.evaluate((el) => el.dispatchEvent(new KeyboardEvent("keydown", { key: "A", bubbles: true, modifierCapsLock: true })));
  await expect(page.getByText("Caps Lock is on.")).toBeVisible();
  await page.getByLabel("Work email").fill("nobody@example.com");
  await page.getByRole("button", { name: "Staff sign in" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "That email and password do not match." })).toBeInViewport();
});

test("staff choose a password with a link, sign out, and sign in again", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "the link works once, and all browsers share one server");
  await page.goto("/desk/password#e2e-link");
  await expect(page).toHaveURL(/\/desk\/password$/); // the token is out of the address bar
  await page.getByLabel("New password").fill("a phrase for the test");
  await page.getByLabel("The same again").fill("a phrase for the test");
  await page.getByRole("button", { name: "Save and sign in" }).click();
  await expect(page.getByRole("button", { name: "Your account: Asha Test" })).toBeVisible();
  await page.goto("/admin/staff");
  await page.getByRole("button", { name: "Make a password link" }).click();
  await expect(page.getByLabel("Password link for Asha Test")).toHaveValue(/\/desk\/password#[\w-]{43}$/);
  await page.getByRole("button", { name: "Your account: Asha Test" }).click();
  await Promise.all([page.waitForEvent("load"), page.getByRole("button", { name: "Sign out" }).click()]);
  await page.getByLabel("Work email").fill("asha@example.com");
  await page.getByLabel("Password").fill("wrong");
  await page.getByRole("button", { name: "Staff sign in" }).click();
  await expect(page.getByText("That email and password do not match.")).toBeVisible();
  await page.getByLabel("Password").fill("a phrase for the test");
  await page.getByRole("button", { name: "Staff sign in" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Staff" })).toBeVisible();
  await page.goto("/desk");
  await expect(page.getByRole("heading", { level: 1, name: "Sales desk" })).toBeVisible();
  await page.getByRole("button", { name: "Your account: Asha Test" }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("button", { name: "Staff sign in" })).toBeVisible();
});

test.describe("once live", () => {
  test.use({ baseURL: async ({}, give, info) => { await give(info.project.metadata.live); } });

  test("robots.txt opens the site and names the sitemaps", async ({ request, baseURL }) => {
    const robots = await (await request.get("/robots.txt")).text();
    // Crawlers that train models are shut out in a group of their own further down.
    expect(robots.split(/\n\s*\n/)[0]).toMatch(/^User-Agent: \*\nAllow: \/\n/);
    expect(robots.split(/\n\s*\n/)[0]).not.toMatch(/^Disallow: \/$/m);
    expect(robots).toContain(`Sitemap: ${baseURL}/sitemap-index.xml`);
    const index = await (await request.get("/sitemap-index.xml")).text();
    const files = [...index.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    expect(files.length).toBeGreaterThan(2);
    for (const file of files) expect((await request.get(file)).status(), file).toBe(200);
    const llms = await request.get("/llms.txt");
    expect(llms.status()).toBe(200);
    expect(await llms.text()).toContain("# NaviSpaces");
  });

  for (const path of ["/", "/navi-mumbai/kharghar", "/navi-mumbai/kharghar/2-bhk", "/projects/hillcrest-kharghar", "/navi-mumbai", "/navi-mumbai/kharghar/property-rates", "/compare/kharghar-vs-panvel", "/tools/stamp-duty-calculator-maharashtra"]) {
    test(`${path} may be listed`, async ({ page }) => {
      expect((await page.goto(path))?.status()).toBe(200);
      expect(await robotsOf(page)).toMatch(/^index, follow/);
    });
  }
  for (const path of ["/saved", "/navi-mumbai/panvel?page=2", "/compare?p=hillcrest-kharghar,karnala-heights-panvel", "/desk", "/admin/projects"]) {
    test(`${path} may not be listed`, async ({ page }) => {
      await page.goto(path);
      expect(await robotsOf(page)).toContain("noindex");
    });
  }
  test("a filter with too few projects has no page", async ({ request }) => {
    expect((await request.get("/navi-mumbai/kharghar/ready-to-move")).status()).toBe(404);
  });
});
