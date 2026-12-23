import { expect, test, type Page } from "@playwright/test";
import { peopleFor, signIn } from "./people";

// One buyer's visit, in order, in one browser. Then a second buyer, who deletes their data.
test.describe.configure({ mode: "serial" });

let page: Page;
let who: ReturnType<typeof peopleFor>;
test.beforeAll(async ({ browser }, info) => {
  who = peopleFor(info.project.name);
  page = await browser.newPage();
});
test.afterAll(async () => { await page.close(); });

const account = () => page.locator(".account");
async function openMenu(on: Page) {
  const menu = on.getByRole("button", { name: "Menu" });
  if (await menu.isVisible()) await menu.click();
}
const saved = () => page.locator(".saved-card");

test("signs in with the code on screen and ticks both boxes", async () => {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Call or WhatsApp me about projects I view.")).not.toBeChecked();
  await expect(dialog.getByLabel("Send me price and possession alerts.")).not.toBeChecked();
  await signIn(page, who.lead, { contact: true, alerts: true });
  await expect(account().getByRole("button")).toHaveText(who.masked);
});

test("saves a project from a card and another from its own page", async () => {
  await page.getByRole("button", { name: "Save Sahyadri Greens" }).first().click();
  await expect(page.getByRole("button", { name: "Sahyadri Greens is saved. Remove it" }).first()).toBeVisible();
  await page.goto("/projects/hillcrest-kharghar");
  await page.getByRole("button", { name: "Save Hillcrest" }).first().click();
  await expect(page.getByRole("button", { name: "Hillcrest is saved. Remove it" }).first()).toBeVisible();
  await openMenu(page); // on a phone the links are behind a button
  await page.getByRole("link", { name: "Saved (2)" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Saved projects" })).toBeVisible();
  await expect(saved()).toHaveCount(2);
  await expect(saved().filter({ hasText: "Hillcrest" })).toBeVisible();
});

test("turns the alerts off and on again", async () => {
  const box = page.getByRole("main").getByLabel("Send me price and possession alerts.");
  await expect(box).toBeChecked();
  const answered = page.waitForResponse("**/api/consent");
  await box.uncheck();
  await expect(page.getByText("Alerts are off.")).toBeVisible();
  expect((await answered).ok()).toBe(true);
  await page.reload();
  await expect(box).not.toBeChecked();
  await box.check();
  await expect(page.getByText("Alerts are on.")).toBeVisible();
});

test("asks for a call back", async () => {
  await page.goto("/projects/hillcrest-kharghar");
  await page.getByRole("button", { name: "Request a call back" }).click();
  await expect(page.getByText("Call back requested.")).toBeVisible();
});

test("downloads a cost sheet", async () => {
  const total = /₹[\d,]+/.exec(await page.getByText("All-in cost", { exact: true }).last().locator("..").innerText())![0];
  await page.getByRole("button", { name: "Get this cost sheet" }).click();
  await page.waitForURL(/\/api\/cost-sheet\/hillcrest-kharghar/);
  await expect(page.locator("body")).toContainText(total);
  await page.goBack();
});

test("compares three projects", async () => {
  await page.goto("/navi-mumbai/kharghar");
  const boxes = page.getByRole("checkbox", { name: /Compare/ });
  for (let i = 0; i < 3; i++) await boxes.nth(i).check();
  await page.getByRole("link", { name: "Compare these three" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Compare projects" })).toBeVisible();
  await expect(page.locator("table.cmp thead h2")).toHaveCount(3);
  await page.getByRole("region", { name: "Comparison" }).getByRole("button", { name: "Clear" }).click();
});

test("withdraws permission to be contacted, then gives it back", async ({ baseURL }) => {
  await page.goto("/");
  await account().getByRole("button").first().click();
  const box = account().getByLabel("Call or WhatsApp me about projects I view.");
  await expect(box).toBeChecked();
  await box.click();
  await expect(box).not.toBeChecked();
  await expect(box).toBeEnabled(); // it is off while the server is asked
  await page.reload();
  await account().getByRole("button").first().click();
  await expect(box).not.toBeChecked();

  // The desk may no longer open the number. On the dev server every request counts as staff.
  const { leads } = await (await page.request.get("/api/desk")).json();
  const id = leads.find((l: { phone: string }) => l.phone === who.masked).id;
  const refused = await page.request.post(`/api/desk/leads/${id}/reveal`, { data: {}, headers: { origin: baseURL! } });
  expect(refused.status()).toBe(403);
  expect((await refused.json()).reason).toBe("no_consent");

  await box.click();
  await expect(box).toBeChecked();
  await expect(box).toBeEnabled();
  // Agreeing again is not an enquiry: the desk may call only once the buyer asks. The staff spec needs that.
  await page.goto("/projects/runway-vista-ulwe");
  await page.getByRole("button", { name: "Request a call back" }).click();
  await expect(page.getByText("Call back requested.")).toBeVisible();
});

test("another buyer deletes their data and the saved list is gone", async ({ browser }) => {
  const other = await browser.newPage();
  await other.goto("/projects/hillcrest-kharghar");
  await other.getByRole("button", { name: "Save Hillcrest" }).first().click(); // asks a stranger to sign in, then saves
  await signIn(other, who.leaver);
  await openMenu(other);
  await expect(other.getByRole("link", { name: "Saved (1)" })).toBeVisible();
  await other.goto("/saved");
  await expect(other.locator(".saved-card")).toHaveCount(1);
  await other.locator(".account > button").click();
  await other.getByRole("button", { name: "Delete my data" }).click();
  await other.getByRole("button", { name: "Yes, delete everything" }).click();
  await expect(other.getByRole("banner").getByRole("button", { name: "Sign in" })).toBeVisible();
  // The page refreshes itself where it stands. Firefox stops a new visit made while that is still going on.
  await expect(other.locator(".saved-card")).toHaveCount(0);
  await other.waitForLoadState("networkidle");
  await other.goto("/saved");
  await expect(other.locator(".saved-card")).toHaveCount(0);
  const me = await other.request.get("/api/saved");
  expect(JSON.stringify(await me.json().catch(() => ({})))).not.toContain("hillcrest");
  await other.close();
});
