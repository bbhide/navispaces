import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { signIn } from "./people";

// WCAG 2.2 AA: what axe can check on every kind of page, then what it cannot: the keyboard, motion, zoom and titles.

const TAGS = process.env.AXE_TAGS?.split(",") ?? ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"];
const SIZES = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } };
/** Its own number, so the buyers of the other specs are not touched. */
const PHONE = "9000055501";

/** Every violation on the page as one line each, so a failure says what to fix. */
async function violations(page: Page): Promise<string[]> {
  // The dev server's own overlay is not part of the site.
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).exclude("nextjs-portal").analyze();
  return violations.flatMap((v) => v.nodes
    // Price pins sit where the projects are, so they can cover each other. WCAG 2.5.8 allows that where the page has
    // another control for the same thing: every pin's project has a card in the list beside the map.
    .filter((n) => !(v.id === "target-size" && n.html.includes("maplibregl-marker")))
    .map((n) => `${v.id}: ${n.target.join(" ")} (${n.any[0]?.message ?? n.all[0]?.message ?? v.help})`));
}

/** Goes down the page a screen at a time, so maps and models that wait to be near the screen are loaded. */
async function loadEverything(page: Page) {
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y < height; y += 600) {
    await page.evaluate((top) => window.scrollTo(0, top), y);
    await page.waitForTimeout(60);
  }
}
/** A map further down is asked for when it comes near the screen, which the page watches for only once it is running. */
const mapUp = (page: Page) => expect(async () => {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.locator(".map").first().scrollIntoViewIfNeeded();
  await expect(page.locator(".maplibregl-canvas").first()).toBeAttached({ timeout: 3000 });
}).toPass({ timeout: 45_000 });

interface Case {
  name: string;
  path: string;
  /** Needs the dev server: a sign-in, a draft or a staff page. */
  dev?: boolean;
  ready?: (page: Page, phone: boolean) => Promise<void>;
}

const CASES: Case[] = [
  { name: "home", path: "/", ready: mapUp },
  { name: "area", path: "/navi-mumbai/kharghar", ready: async (p) => { await loadEverything(p); await mapUp(p); } },
  { name: "filter", path: "/navi-mumbai/kharghar/2-bhk", ready: async (p) => { await loadEverything(p); await mapUp(p); } },
  {
    name: "project", path: "/projects/sahyadri-greens-panvel",
    ready: async (p) => {
      await loadEverything(p);
      await mapUp(p);
      await expect(p.locator(".tour-canvas canvas")).toBeAttached({ timeout: 30_000 });
    },
  },
  { name: "compare", path: "/compare?p=hillcrest-kharghar,karnala-heights-panvel", ready: async (p) => { await expect(p.locator("table.cmp")).toBeVisible(); } },
  { name: "compare-empty", path: "/compare", ready: async (p) => { await expect(p.getByRole("option", { name: /Hillcrest/ }).first()).toBeAttached(); } },
  { name: "area-comparison", path: "/compare/kharghar-vs-panvel" },
  { name: "hub", path: "/navi-mumbai" },
  { name: "calculator", path: "/tools/stamp-duty-calculator-maharashtra" },
  { name: "rates", path: "/navi-mumbai/kharghar/property-rates" },
  { name: "station", path: "/navi-mumbai/near/central-park-station" },
  { name: "developer", path: "/developers/northbay-developers" },
  { name: "guides", path: "/guides", dev: true },
  { name: "guide", path: "/guides/what-all-in-cost-includes", dev: true },
  { name: "rate-data", path: "/data" },
  { name: "privacy", path: "/privacy" },
  { name: "terms", path: "/terms" },
  { name: "about", path: "/about" },
  { name: "method", path: "/method" },
  { name: "not-found", path: "/projects/no-such-project" },
  { name: "walkthrough", path: "/walkthrough/kalpataru-park-riviera", dev: true, ready: async (p) => { await expect(p.locator(".tour-canvas canvas")).toBeAttached({ timeout: 30_000 }); } },
];

for (const [size, viewport] of Object.entries(SIZES)) {
  test.describe(`axe, ${size}`, () => {
    test.use({ viewport });

    for (const c of CASES) {
      test(`${c.name} page`, async ({ page }, info) => {
        await page.goto(c.dev ? info.project.metadata.dev + c.path : c.path);
        await expect(page.getByRole("heading", { level: 1 })).toBeAttached();
        await c.ready?.(page, size === "phone");
        expect(await violations(page)).toEqual([]);
      });
    }

    test("phone menu, sign-in sheet, account menu and saved page", async ({ page }, info) => {
      const dev = info.project.metadata.dev;
      await page.goto(`${dev}/privacy`);
      if (size === "phone") {
        await page.getByRole("button", { name: "Menu" }).click();
        await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
        expect(await violations(page), "phone menu").toEqual([]);
        await page.keyboard.press("Escape");
      }
      await page.getByRole("banner").getByRole("button", { name: "Sign in" }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      expect(await violations(page), "sign-in sheet").toEqual([]);
      await signIn(page, size === "phone" ? PHONE : "9000055502");
      await page.goto(`${dev}/projects/hillcrest-kharghar`);
      await page.getByRole("button", { name: "Save Hillcrest" }).first().click();
      await expect(page.getByRole("button", { name: "Hillcrest is saved. Remove it" }).first()).toBeVisible();
      await page.goto(`${dev}/saved`);
      await expect(page.locator(".saved-card")).toHaveCount(1);
      await page.locator(".account > button").click();
      expect(await violations(page), "saved, with the account menu").toEqual([]);
    });

    test("sales desk with a lead open", async ({ page }, info) => {
      await page.goto(`${info.project.metadata.dev}/desk`);
      await page.locator(".lead").first().click();
      await expect(page.locator(".desk-detail h2")).toBeVisible();
      expect(await violations(page)).toEqual([]);
    });

    test("admin pages", async ({ page }, info) => {
      for (const path of ["/admin", "/admin/projects", "/admin/projects/karnala-heights-panvel", "/admin/projects/karnala-heights-panvel#prices", "/admin/areas", "/admin/areas/map", "/admin/areas/kharghar", "/admin/spreadsheet", "/admin/imports", "/admin/review", "/admin/staff", "/admin/activity"]) {
        await page.goto(info.project.metadata.dev + path);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        expect.soft(await violations(page), path).toEqual([]);
      }
    });
  });
}

/** What has the keyboard, in words a failure can be read from. */
const focused = (page: Page) => page.evaluate(() => {
  const el = document.activeElement as HTMLElement | null;
  return el ? `${el.tagName.toLowerCase()} "${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 40)}"` : "nothing";
});

/** Presses Tab until the element has the keyboard. WebKit on a Mac moves to links only with Alt held. */
async function tabTo(page: Page, target: Locator, browser: string, limit = 120) {
  await expect(target).toBeVisible();
  for (let i = 0; i < limit; i++) {
    if (await target.evaluate((el) => el === document.activeElement)) return;
    await page.keyboard.press(browser === "webkit" ? "Alt+Tab" : "Tab");
  }
  throw new Error(`Tab never reached ${target}. It stopped on ${await focused(page)}.`);
}

/** Tabs through the whole page and lists what shows no focus ring, or is hidden behind something while focused. */
async function badFocus(page: Page, stops: number): Promise<string[]> {
  const bad = new Set<string>();
  for (let i = 0; i < stops; i++) {
    await page.keyboard.press("Tab");
    const problem = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement;
      if (!el || el === document.body) return "";
      // The radio inside a flat's box and the dev server's own button are not ours to ring.
      if (el.closest("nextjs-portal")) return "";
      const name = `${el.tagName.toLowerCase()}.${el.className} "${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 40)}"`;
      if (getComputedStyle(el).outlineStyle === "none") return `no focus ring: ${name}`;
      const r = el.getBoundingClientRect();
      const top = document.elementFromPoint(Math.min(innerWidth - 1, Math.max(0, r.x + r.width / 2)), Math.min(innerHeight - 1, Math.max(0, r.y + r.height / 2)));
      // Price pins lie over one another by nature. Anything else must not be covered.
      if (top && !el.contains(top) && !top.contains(el) && !el.classList.contains("pin") && !el.closest("label")?.contains(top)) return `covered: ${name} by ${top.tagName}.${top.className}`;
      return "";
    });
    if (problem) bad.add(problem);
  }
  return [...bad];
}

test.describe("keyboard", () => {
  test("the first Tab offers a way past the header, and it works", async ({ page }) => {
    await page.goto("/privacy");
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Skip to main content" });
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport();
    await page.keyboard.press("Enter");
    await expect(page.locator("#main")).toBeFocused();
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => Boolean(document.activeElement?.closest("main")))).toBe(true);
  });

  test("the phone menu opens, closes with Escape and gives the keyboard back", async ({ page, browserName }) => {
    await page.setViewportSize(SIZES.phone);
    await page.goto("/privacy");
    const button = page.getByRole("button", { name: "Menu" });
    await expect(button).toHaveAttribute("aria-expanded", "false");
    await tabTo(page, button, browserName);
    await page.keyboard.press("Enter");
    await expect(button).toHaveAttribute("aria-expanded", "true");
    await tabTo(page, page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Compare" }), browserName);
    await page.keyboard.press("Escape");
    await expect(button).toHaveAttribute("aria-expanded", "false");
    await expect(button).toBeFocused();
  });

  test("a buyer saves, signs in, asks for a call and compares without a mouse", async ({ page, browserName }, info) => {
    const dev = info.project.metadata.dev;
    await page.goto(`${dev}/projects/hillcrest-kharghar`);
    const save = page.getByRole("main").getByRole("button", { name: /^(Save Hillcrest|Hillcrest is saved)/ });
    await expect(save).toBeEnabled();
    await tabTo(page, save, browserName);
    await page.keyboard.press("Enter");

    const sheet = page.getByRole("dialog");
    await expect(sheet.getByLabel("Mobile number")).toBeFocused();
    const inside = () => page.evaluate(() => Boolean(document.activeElement?.closest("dialog")));
    for (const key of ["Tab", "Shift+Tab"]) {
      for (let i = 0; i < 9; i++) {
        await page.keyboard.press(key);
        expect(await inside(), `${key} ${i + 1} left the sheet, to ${await focused(page)}`).toBe(true);
      }
    }
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
    await expect(save).toBeFocused();

    await page.keyboard.press("Enter");
    await page.keyboard.type("9000055503");
    await page.keyboard.press("Enter");
    const code = sheet.getByLabel("Code");
    await expect(code).toBeFocused();
    const right = (await sheet.locator(".demo-code b").innerText()).replace(/\D/g, "");
    await page.keyboard.type(right === "000000" ? "111111" : "000000");
    await page.keyboard.press("Enter");
    await expect(sheet.getByRole("alert")).toBeVisible();
    await expect(code).toHaveAttribute("aria-invalid", "true");
    await code.fill(right);
    await code.press("Enter");
    await expect(sheet).toBeHidden();
    await expect(save).toHaveAccessibleName("Hillcrest is saved. Remove it");
    await expect(save).toBeFocused();

    const call = page.getByRole("button", { name: "Request a call back" });
    await page.route("**/api/callback", (route) => route.fulfill({ status: 500, body: "{}" }), { times: 1 });
    await tabTo(page, call, browserName);
    await page.keyboard.press("Enter");
    await expect(page.locator(".contact").getByRole("alert")).toContainText("did not go through");
    await page.keyboard.press("Enter");
    await expect(page.locator(".contact").getByRole("status")).toContainText("Call back requested.");

    await page.goto(`${dev}/navi-mumbai/kharghar`);
    const boxes = page.getByRole("checkbox", { name: /Compare/ });
    for (let i = 0; i < 2; i++) {
      await tabTo(page, boxes.nth(i), browserName);
      await page.keyboard.press("Space");
      await expect(boxes.nth(i)).toBeChecked();
    }
    const go = page.getByRole("link", { name: "Compare these two" });
    await tabTo(page, go, browserName, 400);
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { level: 1, name: "Compare projects" })).toBeVisible();
    await page.getByRole("region", { name: "Comparison", exact: true }).getByRole("button", { name: "Clear" }).press("Enter");
  });

  test("the keyboard goes into the map and comes out again", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "Which things take Tab differs by browser; the trap would be the page's, not the browser's.");
    await page.goto("/");
    await mapUp(page);
    await tabTo(page, page.locator(".maplibregl-canvas"), browserName, 200);
    await page.keyboard.press("ArrowRight");
    for (let i = 0; i < 60; i++) {
      await page.keyboard.press("Tab");
      if (await page.evaluate(() => !document.activeElement?.closest(".search-map"))) return;
    }
    throw new Error(`Still in the map, on ${await focused(page)}.`);
  });

  for (const [name, path, size] of [["home", "/", "desktop"], ["project", "/projects/sahyadri-greens-panvel", "desktop"], ["project", "/projects/sahyadri-greens-panvel", "phone"], ["area", "/navi-mumbai/kharghar", "phone"]] as const) {
    test(`every Tab stop on the ${name} page shows, ${size}`, async ({ page, browserName }) => {
      test.skip(browserName !== "chromium", "The rings are the same style in every browser.");
      await page.setViewportSize(SIZES[size]);
      await page.goto(path);
      await loadEverything(page);
      await mapUp(page);
      await page.evaluate(() => window.scrollTo(0, 0));
      expect(await badFocus(page, 90)).toEqual([]);
    });
  }
});

test.describe("motion, zoom and names", () => {
  test("with less motion asked for, the 3D building jumps instead of turning", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/projects/sahyadri-greens-panvel");
    await page.locator("#building").scrollIntoViewIfNeeded();
    const canvas = page.locator(".tour-canvas canvas");
    await expect(canvas).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: /Look inside floor/ }).click();
    await page.waitForTimeout(150); // the turn would take 700 ms
    const early = await canvas.screenshot();
    await page.waitForTimeout(900);
    expect((await canvas.screenshot()).equals(early)).toBe(true);
  });

  test("with less motion asked for, the list does not glide to a chosen card", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addInitScript(() => {
      const w = window as unknown as { glides: string[] };
      w.glides = [];
      const real = Element.prototype.scrollIntoView;
      Element.prototype.scrollIntoView = function (o?: boolean | ScrollIntoViewOptions) {
        w.glides.push(typeof o === "object" ? (o.behavior ?? "auto") : "auto");
        real.call(this, o);
      };
    });
    await page.goto("/");
    await page.locator(".card").nth(1).locator(".card-price").click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { glides: string[] }).glides.length)).toBeGreaterThan(0);
    expect(await page.evaluate(() => (window as unknown as { glides: string[] }).glides)).not.toContain("smooth");
  });

  const PUBLIC = CASES.filter((c) => !c.dev && c.name !== "not-found");

  test("at 200% zoom no public page needs sideways scrolling", async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 400 }); // 1280 by 800, zoomed to 200%
    for (const c of PUBLIC) {
      await page.goto(c.path);
      await expect(page.getByRole("heading", { level: 1 })).toBeAttached();
      expect.soft(await page.evaluate(() => document.documentElement.scrollWidth), c.path).toBeLessThanOrEqual(640);
      // Nothing is cut off either: a box that hides its overflow must hold what is in it. Maps and models draw past their edge on purpose.
      expect.soft(await page.evaluate(() => [...document.querySelectorAll<HTMLElement>("main *")].filter((el) =>
        getComputedStyle(el).overflowX === "hidden" && el.scrollWidth > el.clientWidth + 4 && el.clientWidth > 4
        && !el.closest(".map, .tour-canvas, .card, .tray, .search-top, .sr")).map((el) => el.className)), c.path).toEqual([]);
    }
    await page.screenshot({ path: ".data/e2e-shots/a11y/zoom-200-method.png" });
    await page.goto("/projects/sahyadri-greens-panvel");
    await page.screenshot({ path: ".data/e2e-shots/a11y/zoom-200-project.png" });
    await page.goto("/");
    await page.screenshot({ path: ".data/e2e-shots/a11y/zoom-200-home.png" });
  });

  test("every page says its language and has its own title", async ({ page }) => {
    const titles = new Map<string, string>();
    for (const c of PUBLIC) {
      await page.goto(c.path);
      await expect(page.locator("html")).toHaveAttribute("lang", "en-IN");
      const title = await page.title();
      expect(title, c.path).toBeTruthy();
      expect.soft(titles.get(title), `${c.path} has the title of another page: ${title}`).toBeUndefined();
      titles.set(title, c.path);
    }
  });
});
