import { expect, type Page } from "@playwright/test";

/** Invented numbers. The staff spec looks for the lead that LEAD leaves behind. */
export const LEAD = "9000012345";
export const LEAD_MASKED = "90xxxxxx45";

/** The buyer spec runs once per browser against one database, so each browser is a different pair of people. */
export function peopleFor(project: string) {
  const n = ["buyer", "buyer-firefox", "buyer-safari", "buyer-iphone"].indexOf(project);
  return { lead: `900001234${5 + n}`, masked: `90xxxxxx4${5 + n}`, leaver: `900006789${n}` };
}

/** Fills in the sign-in dialog, which must be open. The code is on screen only on the dev server. */
export async function signIn(page: Page, phone: string, consents: { contact?: boolean; alerts?: boolean } = {}) {
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Mobile number").fill(phone);
  if (consents.contact) await dialog.getByLabel("Call or WhatsApp me about projects I view.").check();
  if (consents.alerts) await dialog.getByLabel("Send me price and possession alerts.").check();
  await dialog.getByRole("button", { name: "Send code" }).click();
  const code = (await dialog.locator(".demo-code b").innerText()).replace(/\D/g, "");
  await dialog.getByLabel("Code").fill(code);
  await dialog.getByRole("button", { name: "Verify and continue" }).click();
  await expect(dialog).toBeHidden();
}

/**
 * Presses `key` in the open sign-in sheet until the keyboard is back where it started, and returns the stops made.
 * Throws if it leaves the sheet or stays where it is. The inside of another site's frame is one stop, named by the
 * element that holds it, however many presses are spent in there.
 */
export async function lap(page: Page, key: string): Promise<string[]> {
  const at = () => page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el?.closest("dialog")) return `outside: ${el?.tagName}`;
    return el.id || (el as HTMLInputElement).labels?.[0]?.textContent?.trim() || el.textContent?.trim() || el.tagName;
  });
  const inFrame = () => page.evaluate(() => Boolean(document.activeElement?.closest("[data-turnstile]")));
  const start = await at();
  const stops = [start];
  for (let presses = 0; presses < 20; presses++) {
    const framed = await inFrame();
    await page.keyboard.press(key);
    const now = await at();
    if (now.startsWith("outside")) throw new Error(`${key} left the sheet after ${stops.join(" > ")}, to ${now}`);
    if (now === start && stops.length > 1) return stops;
    if (now === stops.at(-1)) {
      if (framed) continue;
      throw new Error(`${key} is stuck at ${now}`);
    }
    stops.push(now);
  }
  throw new Error(`${key} never came round: ${stops.join(" > ")}`);
}
