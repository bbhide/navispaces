import { expect, test, type Page } from "@playwright/test";
import { lap } from "./people";

// The real Turnstile widget, with the keys Cloudflare publishes for testing, on a production build that enforces the
// Content-Security-Policy. It needs the internet: `E2E_TURNSTILE=1 npm run test:e2e -- --project=turnstile`.

const PASSES = "1x00000000000000000000AA", ASKS = "3x00000000000000000000FF";

/** Opens the sheet with the widget drawn. The key is fixed in the build, so the other one is put in on the way. */
async function open(page: Page, key: string): Promise<string[]> {
  const refused: string[] = [];
  page.on("console", (m) => { if (/Content Security Policy/i.test(m.text())) refused.push(m.text()); });
  if (key !== PASSES) {
    await page.route("**/_next/static/**/*.js", async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: (await response.text()).replaceAll(PASSES, key) });
    });
  }
  const response = await page.goto("/projects/hillcrest-kharghar");
  expect(response!.headers()["content-security-policy"]).toContain("https://challenges.cloudflare.com"); // enforced
  await page.getByRole("banner").getByRole("button", { name: "Sign in" }).click();
  await expect(page.locator("[name=cf-turnstile-response]")).toBeAttached({ timeout: 30_000 });
  await expect.poll(() => page.frames().some((f) => f.url().startsWith("https://challenges.cloudflare.com/")), { timeout: 30_000 }).toBe(true);
  return refused;
}
const send = (page: Page) => page.getByRole("dialog").getByRole("button", { name: "Send code" });

test("a check that passes by itself: Tab goes round, and the sign-in works", async ({ page }) => {
  const refused = await open(page, PASSES);
  await expect(send(page)).toBeEnabled({ timeout: 30_000 });
  await page.getByRole("textbox", { name: "Mobile number" }).focus();
  for (const key of ["Tab", "Shift+Tab"]) {
    const stops = await lap(page, key);
    console.log(`${key}: ${stops.join(" > ")}`);
    expect(stops.join()).toContain("Send code");
  }
  await page.getByRole("textbox", { name: "Mobile number" }).fill("9000077701");
  await send(page).click();
  const code = (await page.locator(".demo-code b").innerText()).replace(/\D/g, "");
  await page.getByRole("textbox", { name: "Code" }).fill(code);
  await page.getByRole("button", { name: "Verify and continue" }).click();
  await expect(page.locator(".account > button")).toHaveText("90xxxxxx01");
  expect(refused).toEqual([]);
});

test("a check that asks: the keyboard reaches it, answers it and gets out again", async ({ page }) => {
  const refused = await open(page, ASKS);
  await page.waitForTimeout(3000); // the frame draws its box a moment after it loads
  await expect(send(page)).toBeDisabled();
  await page.getByRole("textbox", { name: "Mobile number" }).focus();
  for (const key of ["Tab", "Shift+Tab"]) {
    const stops = await lap(page, key);
    console.log(`${key}: ${stops.join(" > ")}`);
    expect(stops.length).toBeGreaterThanOrEqual(6); // the five controls in use, and the check
  }
  const inCheck = () => page.evaluate(() => Boolean(document.activeElement?.closest("[data-turnstile]")));
  for (let i = 0; i < 8 && !(await inCheck()); i++) await page.keyboard.press("Tab");
  expect(await inCheck()).toBe(true);
  await page.keyboard.press("Space");
  await expect(send(page)).toBeEnabled({ timeout: 30_000 });
  expect(refused).toEqual([]);
});
