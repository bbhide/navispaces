import { expect, type Page } from "@playwright/test";

/** Invented numbers. The staff spec looks for the lead that LEAD leaves behind. */
export const LEAD = "9000012345";
export const LEAD_MASKED = "90xxxxxx45";
export const LEAVER = "9000067890";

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
