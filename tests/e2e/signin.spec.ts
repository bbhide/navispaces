import { expect, test, type Page } from "@playwright/test";
import { lap } from "./people";

// The sign-in sheet: where the keyboard goes, and what closing it means. On the dev server, whose codes are on screen.

const PROJECT = "/projects/hillcrest-kharghar";
const sheet = (page: Page) => page.getByRole("dialog");
const header = (page: Page) => page.getByRole("banner").getByRole("button", { name: "Sign in" });

/** Up to the last button of the sheet, with the right code typed in. */
async function typeCode(page: Page, phone: string) {
  await sheet(page).getByLabel("Mobile number").fill(phone);
  await sheet(page).getByRole("button", { name: "Send code" }).click();
  await sheet(page).getByLabel("Code").fill((await sheet(page).locator(".demo-code b").innerText()).replace(/\D/g, ""));
}

test("Tab passes through a Turnstile box, whose hidden input and frame it cannot see", async ({ page }) => {
  await page.goto(PROJECT);
  await page.getByRole("button", { name: "Request a call back" }).click();
  // What Cloudflare's script leaves in the page, without asking Cloudflare. turnstile.spec.ts has the real one.
  await sheet(page).evaluate((el) => {
    const box = document.createElement("div");
    box.dataset.turnstile = "";
    const host = document.createElement("div");
    host.id = "widget";
    const frame = document.createElement("iframe");
    frame.srcdoc = "<button>Verify you are human</button>";
    host.attachShadow({ mode: "closed" }).append(frame);
    const answer = document.createElement("input");
    answer.type = "hidden";
    answer.name = "cf-turnstile-response";
    box.append(host, answer);
    el.querySelector(".login-row")!.before(box);
    // And one after the last button, where the old way of walking the list stuck.
    el.querySelector("form")!.append(answer.cloneNode());
  });
  // A closed shadow root hides the frame from locators, but not from the list of frames.
  await expect.poll(async () => page.frames()[1]?.evaluate(() => document.readyState === "complete" && document.querySelectorAll("button").length)).toBe(1);
  await sheet(page).getByLabel("Mobile number").focus();
  for (const key of ["Tab", "Shift+Tab"]) {
    const stops = await lap(page, key);
    expect(stops, key).toHaveLength(7);
    expect(stops.join(), key).toContain("widget");
  }
});

for (const [what, button, api] of [["call back", "Request a call back", "/api/callback"], ["save", "Save Hillcrest", "/api/saved"]] as const) {
  test(`closing the sheet while a code is checked signs in but makes no ${what}`, async ({ page }) => {
    await page.goto(PROJECT);
    const sent: string[] = [];
    page.on("request", (r) => { if (r.method() === "POST" && r.url().endsWith(api)) sent.push(r.url()); });
    let answer = () => {};
    const closed = new Promise<void>((resolve) => { answer = resolve; });
    await page.route("**/api/otp/verify", async (route) => {
      const response = await route.fetch(); // the server has set the session by now
      await closed;
      await route.fulfill({ response });
    });
    await page.getByRole("main").getByRole("button", { name: button }).first().click();
    await typeCode(page, what === "save" ? "9000066602" : "9000066601");
    const asked = page.waitForRequest("**/api/otp/verify");
    await sheet(page).getByRole("button", { name: "Verify and continue" }).click();
    await asked;
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toBeHidden();
    await expect(header(page)).toBeVisible();
    answer();
    await expect(page.locator(".account > button")).toHaveText(what === "save" ? "90xxxxxx02" : "90xxxxxx01");
    await page.waitForTimeout(1000);
    expect(sent).toEqual([]);
    await expect(page.getByText("Call back requested.")).toHaveCount(0);
    expect(JSON.stringify(await (await page.request.get("/api/saved")).json())).not.toContain("hillcrest");
  });
}

test("closing gives the keyboard back without moving the page, and never to the page itself", async ({ page }) => {
  await page.goto(PROJECT);
  const call = page.getByRole("button", { name: "Request a call back" });
  await expect(header(page)).toBeVisible();
  await call.click();
  await expect(sheet(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(call).toBeFocused();

  // As in Safari, where a click focuses not the button but the nearest thing around it that takes focus: #main.
  const pressLikeSafari = () => call.evaluate((el) => {
    document.getElementById("main")!.focus({ preventScroll: true });
    (el as HTMLElement).click();
  });
  await pressLikeSafari();
  await expect(sheet(page)).toBeVisible();
  const before = await page.evaluate(() => window.scrollY);
  expect(before).toBeGreaterThan(0);
  await page.keyboard.press("Escape");
  await expect(header(page)).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(before);

  // The button that opened it may be gone by the time it closes.
  await call.focus();
  await page.keyboard.press("Enter");
  await expect(sheet(page)).toBeVisible();
  await call.evaluate((el) => { (el as HTMLElement).style.display = "none"; el.replaceWith(el.cloneNode(true)); });
  await page.keyboard.press("Escape");
  await expect(header(page)).toBeFocused();
});
