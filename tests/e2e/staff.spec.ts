import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { LEAD, LEAD_MASKED } from "./people";

// Asha, an admin put in the staff table by serve.mjs, works through the lead the buyer spec left and then the catalogue.
test.describe.configure({ mode: "serial" });

let page: Page;
test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  page.on("dialog", (d) => void d.accept()); // "Are you sure?"
});
test.afterAll(async () => { await page.close(); });

const PROJECT = "/admin/projects/hillcrest-kharghar";
const lead = () => page.locator(".lead", { hasText: LEAD_MASKED });
const detail = () => page.locator(".desk-detail");
/** Opens a part of the project page. */
const tab = (name: string) => page.getByRole("tab", { name: new RegExp(`^${name}`) }).click();
const part = (heading: string) => page.locator("section").filter({ has: page.getByRole("heading", { level: 2, name: heading, exact: true }) });

test.describe("sales desk", () => {
  test("shows the buyer with the number hidden until it is asked for", async () => {
    await page.goto("/desk");
    await expect(lead()).toContainText("Call back");
    await expect(page.locator("body")).not.toContainText(LEAD);
    await lead().click();
    await expect(detail().getByText("Can contact", { exact: true })).toBeVisible();
    await detail().getByRole("button", { name: "Show the number" }).click();
    await expect(detail().getByRole("heading", { level: 2 })).toHaveText(`${LEAD.slice(0, 5)} ${LEAD.slice(5)}`);
    await expect(detail().getByRole("link", { name: "Call" })).toHaveAttribute("href", `tel:+91${LEAD}`);
  });

  test("refuses a number nobody may call", async ({ baseURL }) => {
    const res = await page.request.post("/api/desk/leads/sample-1/reveal", { data: {}, headers: { origin: baseURL! } });
    expect(res.status()).toBe(403);
    expect(await res.text()).not.toMatch(/"phone"/);
    const outside = await page.request.post("/api/desk/leads/sample-1/reveal", { data: {}, headers: { origin: "https://elsewhere.example" } });
    expect(outside.status()).toBe(403);
  });

  test("sets a status and an owner, and adds a note", async () => {
    await detail().getByLabel("Status").selectOption({ index: 1 });
    await expect(detail().getByLabel("Status")).toBeEnabled();
    await detail().getByLabel("Owner").selectOption({ label: "Asha Test" });
    await expect(lead()).toContainText("Asha Test");
    await detail().getByLabel("Add a note").fill("Wants a higher floor.");
    await detail().getByRole("button", { name: "Save note" }).click();
    await expect(detail().locator(".desk-notes")).toContainText("Wants a higher floor.");
    await page.reload();
    await lead().click();
    await expect(detail().locator(".desk-notes")).toContainText("Wants a higher floor.");
  });

  test("exports the list with numbers still hidden", async () => {
    const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export these leads (CSV)" }).click()]);
    const csv = await readFile(await file.path(), "utf8");
    expect(csv).toContain(LEAD_MASKED);
    expect(csv).not.toContain(LEAD);
  });

  test("on a phone, choosing a lead goes to it", async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/desk");
    await lead().click();
    await expect(detail().getByRole("heading", { level: 2 })).toBeInViewport();
    await page.setViewportSize({ width: 1440, height: 900 });
  });
});

test.describe("admin", () => {
  test("a new price reaches the public page", async () => {
    await page.goto("/admin/projects");
    await page.getByRole("link", { name: "Hillcrest", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Hillcrest" })).toBeVisible();
    await tab("Flats and prices");
    const price = part("Price");
    await price.getByLabel("New rate, rupees per sq ft of carpet").fill("15900");
    await price.getByLabel("Source").fill("Test cost sheet");
    await price.getByRole("button", { name: "Record price" }).click();
    await expect(page.getByText("Price recorded.")).toBeVisible();
    // Pages are kept for up to a minute; a save should clear them at once.
    await expect(async () => {
      await page.goto("/projects/hillcrest-kharghar");
      await expect(page.locator(".facts")).toContainText("₹15,900", { timeout: 1000 });
    }).toPass({ timeout: 65_000 });
  });

  test("records that a price was checked today", async () => {
    await page.goto(`${PROJECT}#prices`);
    await page.getByRole("button", { name: "Checked today, no change" }).click();
    await expect(page.getByText("Marked as checked today.")).toBeVisible();
  });

  test("takes a page off the site, gives the reason, and puts it back", async () => {
    await page.goto(PROJECT);
    await page.getByRole("button", { name: "Unpublish" }).click();
    await expect(page.getByText("Not public", { exact: true })).toBeVisible();
    await expect(async () => expect((await page.request.get("/projects/hillcrest-kharghar")).status()).toBe(404)).toPass({ timeout: 65_000 });
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(page.getByText("Public", { exact: true })).toBeVisible();
    await expect(async () => expect((await page.request.get("/projects/hillcrest-kharghar")).status()).toBe(200)).toPass({ timeout: 65_000 });

    // A new project has nearly everything missing, so it says what and will not go up.
    await page.goto("/admin/projects/new");
    await page.getByLabel("Name", { exact: true }).fill("Test Orchard");
    await page.getByLabel("Developer, as buyers know it").fill("Test Builders");
    await page.getByLabel("MahaRERA number").fill("P52000099999");
    await page.getByRole("button", { name: "Add project" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Test Orchard" })).toBeVisible();
    await expect(page.locator(".window.is-closed li")).not.toHaveCount(0);
    // Each thing that is missing leads to the tab where it is put right.
    await page.locator(".checklist").getByRole("link", { name: "Position" }).click();
    await expect(page.getByRole("tab", { name: /^Position/ })).toHaveAttribute("aria-selected", "true");
    await expect(part("Position")).toBeVisible();
    // And a save there leaves that tab open.
    await part("Position").getByLabel("Latitude").fill("18.99");
    await part("Position").getByLabel("Longitude").fill("73.11");
    await part("Position").getByRole("button", { name: "Save position" }).click();
    await expect(part("Position").getByText("Saved.")).toBeVisible();
    await expect(page).toHaveURL(/#position$/);
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(page.locator("main [role=alert]").first()).toBeVisible();
    expect((await page.request.get(page.url().replace("/admin", ""))).status()).toBe(404);
  });

  test("changes a project by spreadsheet, after a preview", async () => {
    await page.goto("/admin/spreadsheet");
    const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Download the template" }).click()]);
    const head = (await readFile(await file.path(), "utf8")).replace(/^\ufeff/, "").split(/\r?\n/)[0].split(",");
    const row: Record<string, string> = { slug: "karnala-heights-panvel", units: "487" };
    const csv = [head.join(","), head.map((h) => row[h] ?? "").join(",")].join("\n");
    await page.getByLabel("CSV or .xlsx file").setInputFiles({ name: "changes.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
    await page.getByRole("button", { name: "Preview" }).click();
    await expect(page.getByText("0 to add, 1 to change, 0 with no change, 0 with errors.")).toBeVisible();
    await page.getByRole("button", { name: "Apply 1 row" }).click();
    await expect(page.getByText("Applied. The catalogue is up to date.")).toBeVisible();
    await page.goto("/admin/projects/karnala-heights-panvel#facts");
    await expect(part("Facts").getByLabel("Homes")).toHaveValue("487");
  });

  test("shows a picture to the public only with permission", async () => {
    await page.goto(`${PROJECT}#pictures`);
    const pictures = part("Pictures");
    const buffer = await page.screenshot({ clip: { x: 0, y: 0, width: 640, height: 400 } });
    const upload = async (alt: string, permission: boolean) => {
      const form = pictures.locator("form").filter({ has: page.getByRole("button", { name: "Upload" }) });
      await form.getByLabel("File").setInputFiles({ name: `${permission}.png`, mimeType: "image/png", buffer });
      await form.getByLabel("What it shows").fill(alt);
      if (permission) {
        await form.getByLabel("Permission given by").fill("A Person, Test Builders");
        await form.getByLabel("Date of the permission").fill("2026-12-01");
        await form.getByLabel("Reference").fill("Test email");
      }
      await form.getByRole("button", { name: "Upload" }).click();
      await expect(pictures.locator(`img[alt="${alt}"]`)).toBeVisible();
    };
    await upload("Test view without permission", false);
    await expect(pictures.getByText("Hidden: no permission on file")).toHaveCount(1);
    await upload("Test view with permission", true);
    await expect(pictures.getByText("Can be shown")).toHaveCount(1);
    await expect(async () => {
      await page.goto("/projects/hillcrest-kharghar");
      await expect(page.locator('img[alt="Test view with permission"]').first()).toBeAttached({ timeout: 1000 });
    }).toPass({ timeout: 65_000 });
    await expect(page.locator('img[alt="Test view without permission"]')).toHaveCount(0);
    const shown = page.locator('img[alt="Test view with permission"]');
    await shown.scrollIntoViewIfNeeded();
    await expect.poll(() => shown.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(640);
    await page.screenshot({ path: ".data/e2e-shots/pictures.png" });
  });

  test("draws the outline of an area on the map", async () => {
    await page.goto("/admin/areas/kharghar");
    const map = page.locator(".outline-map");
    await map.scrollIntoViewIfNeeded();
    // The map takes clicks once its style is in, and nothing on the page says when, so the first is tried until it counts.
    await expect(async () => {
      await map.click({ position: { x: 400, y: 160 } });
      await expect(page.getByText("1 of at least 4 points.")).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 45_000 });
    const save = page.getByRole("button", { name: "Save and confirm" });
    await map.click({ position: { x: 700, y: 160 } });
    await expect(page.getByText("2 of at least 4 points.")).toBeVisible();
    await expect(save).toBeDisabled();
    await map.click({ position: { x: 700, y: 380 } });
    await map.click({ position: { x: 400, y: 380 } });
    await expect(page.locator(".outline-count")).toContainText("inside");
    await expect(save).toBeEnabled();
    await expect(page.locator(".outline-count")).toContainText(/About [\d.]+ sq km\./);
    // Far too large: it says its size, and why it cannot be saved.
    await page.getByText("Use a GeoJSON file or text instead").click();
    await page.getByLabel("Or paste the shape here").fill(JSON.stringify({ type: "Polygon", coordinates: [[[73, 19], [73.1, 19], [73.1, 19.1], [73, 19.1], [73, 19]]] }));
    await expect(page.locator(".outline-count")).toContainText(/About 1\d\d sq km\./);
    await expect(page.getByRole("alert").filter({ hasText: "This outline cannot be saved." })).toContainText("limit for one area is");
    await expect(save).toBeDisabled();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(save).toBeEnabled();
    const [sent] = await Promise.all([page.waitForRequest((r) => r.method() === "PATCH"), save.click()]);
    const ring = JSON.parse(sent.postDataJSON().boundary).coordinates[0];
    expect(ring).toHaveLength(5); // four corners, and the first again to close it
    await expect(page.getByText("Saved and confirmed.")).toBeVisible();
  });

  test("asks before a pin outside its area's outline takes the project off the site", async () => {
    await page.goto(`${PROJECT}#position`);
    const position = part("Position");
    await position.getByLabel("Latitude").fill("18.975");
    await position.getByLabel("Longitude").fill("73.12");
    await position.getByLabel("Position checked").check();
    await position.getByRole("button", { name: "Save position" }).click();
    await expect(position.getByRole("alert")).toContainText("This pin is outside the outline of Kharghar.");
    await expect(position).toContainText("A project with no area is not shown to the public.");
    await position.getByRole("button", { name: "Save anyway and move it to no area" }).click();
    await expect(position.getByText("Saved.")).toBeVisible();
  });

  test("runs an import and shows what it brought in for review", async () => {
    await page.goto("/admin/imports");
    await expect(page.getByRole("heading", { level: 1, name: "Imports" })).toBeVisible();
    await page.getByRole("button", { name: "Run import" }).click();
    await expect(page.getByText("Finished").first()).toBeVisible({ timeout: 60_000 });
    await page.goto("/admin/review");
    await expect(page.getByRole("heading", { level: 1, name: "Position review" })).toBeVisible();
    await expect(page.locator(".admin-jump").first()).toContainText(/\([1-9]\d*\)/);
  });

  test("the list is filtered, put in order and paged from its address", async ({ baseURL }) => {
    // Enough for a second page, however many the import brought.
    for (let i = 1; i <= 8; i++) {
      const res = await page.request.post("/api/admin/projects", { data: { name: `Test Filler ${i}`, developer: "Test Builders", rera_no: `P5200008888${i}` }, headers: { origin: baseURL! } });
      expect(res.ok(), await res.text()).toBe(true);
    }
    await page.goto("/admin/projects?size=25");
    const rows = page.locator(".admin-table tbody tr");
    await expect(rows).toHaveCount(25);
    await expect(page.locator(".pager-range")).toHaveText(/^1 to 25 of \d+$/);
    await page.getByRole("link", { name: "Next" }).click();
    await expect(page.locator(".pager-range")).toHaveText(/^26 to /);
    await page.getByRole("combobox", { name: "Area" }).selectOption({ label: "Kharghar" });
    await expect(page).toHaveURL(/area=kharghar/);
    await expect(page).not.toHaveURL(/page=/);
    await expect(rows.first()).toContainText("Kharghar");
    await page.getByRole("columnheader", { name: "Project" }).getByRole("link").click();
    await expect(page.getByRole("columnheader", { name: "Project" })).toHaveAttribute("aria-sort", "descending");
    await page.getByLabel("Search", { exact: true }).fill("no such project");
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await expect(page.getByText("No projects match.")).toBeVisible();
    await page.goBack();
    await expect(rows.first()).toContainText("Kharghar");
    await page.getByRole("link", { name: "Remove Area: Kharghar" }).click();
    await expect(page).not.toHaveURL(/area=/);
  });

  for (const [size, width, height] of [["a desktop", 1440, 900], ["a phone", 390, 844]] as const) {
    test(`many projects are changed at once on ${size}`, async () => {
      await page.setViewportSize({ width, height });
      await page.goto("/admin/projects?size=25");
      const bar = page.getByRole("region", { name: "Change the chosen projects" });
      await expect(bar).toHaveCount(0);
      await page.getByRole("checkbox", { name: "Choose every row on this page" }).check();
      await bar.getByRole("button", { name: /^Choose all \d+ that match$/ }).click();
      const all = Number((await page.locator(".pager-range").innerText()).split(" of ")[1].replaceAll(",", ""));
      await expect(bar).toContainText(`${all} chosen`);
      await bar.getByRole("button", { name: "Clear" }).click();
      await expect(bar).toHaveCount(0);

      await page.getByRole("checkbox", { name: "Choose Karnala Heights", exact: true }).check();
      await expect(bar).toBeInViewport({ ratio: 0.95 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await bar.getByRole("button", { name: "Unpublish" }).click();
      await expect(page.getByText("1 project unpublished.")).toBeVisible();

      // One can be published and one cannot, and the one that cannot says why.
      await page.goto("/admin/projects?size=100&search=Test Orchard");
      await page.getByRole("checkbox", { name: "Choose Test Orchard", exact: true }).check();
      await bar.getByRole("button", { name: "Publish", exact: true }).click();
      await expect(page.getByRole("alert").filter({ hasText: "1 project was left as it was." })).toContainText("Test Orchard");
      await expect(bar).toContainText("1 chosen");

      await page.goto("/admin/projects?search=Karnala Heights");
      await page.getByRole("checkbox", { name: "Choose Karnala Heights", exact: true }).check();
      const [file] = await Promise.all([page.waitForEvent("download"), bar.getByRole("button", { name: "Export CSV" }).click()]);
      expect(await readFile(await file.path(), "utf8")).toContain("Ready to publish");
      await bar.getByRole("button", { name: "Publish", exact: true }).click();
      await expect(page.getByText("1 project published.")).toBeVisible();
      await page.setViewportSize({ width: 1440, height: 900 });
    });
  }

  test("on a phone the menu opens as a drawer and closes again", async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/admin");
    const areas = page.getByRole("link", { name: "Areas", exact: true });
    await expect(areas).toBeHidden();
    await page.getByRole("button", { name: "Menu" }).click();
    await expect(areas).toBeInViewport();
    await page.keyboard.press("Escape");
    await expect(areas).toBeHidden();
    await page.getByRole("button", { name: "Menu" }).click();
    await areas.click();
    await expect(page.getByRole("heading", { level: 1, name: "Areas" })).toBeVisible();
    await expect(areas).toBeHidden();
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test("adds a member of staff and switches them off", async () => {
    await page.goto("/admin/staff");
    const form = part("Add a person");
    await form.getByLabel("Name").fill("Ravi Test");
    await form.getByLabel("Work email").fill("ravi@example.com");
    await form.getByRole("button", { name: "Add" }).click();
    const row = page.getByRole("row").filter({ hasText: "ravi@example.com" });
    await expect(row.getByText("On", { exact: true })).toBeVisible();
    await row.getByRole("button", { name: "Switch off" }).click();
    await expect(row.getByText("Off", { exact: true })).toBeVisible();
  });

  test("the activity log has all of it", async () => {
    await page.goto("/admin/activity");
    const actions = await page.getByLabel("Action").locator("option").evaluateAll((all) => all.map((o) => (o as HTMLOptionElement).value));
    for (const wanted of [/^lead_reveal$/, /^lead_reveal_refused$/, /note/, /lead_export/, /price/, /checked/, /publish/, /spreadsheet|sheet/, /media|picture/, /area/, /import/, /staff/]) {
      expect(actions.some((a) => wanted.test(a)), `${wanted} in ${actions.join(", ")}`).toBe(true);
    }
    await expect(page.locator("main")).not.toContainText(LEAD);
  });
});
