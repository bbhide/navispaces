import { prerender } from "react-dom/static";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { AuthProvider, type Me } from "@/components/Auth";
import { Analytics } from "@/components/Analytics";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import { isStaffPath } from "@/components/SiteLink";
import { changeConsent, leave } from "@/components/account";
import { q } from "@/lib/db";

let path = "/";
vi.mock("next/navigation", async (original) => ({ ...(await original<typeof import("next/navigation")>()), usePathname: () => path, useRouter: () => ({ refresh() {}, push() {} }) }));
// So that a link followed inside the app can be told from one the browser loads afresh.
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a data-in-app="" href={href}>{children}</a> }));

const me: Me = { phone: "90xxxxxx01", consentContact: true, consentAlerts: false };
let shown: (Me | null)[];
const setMe = (m: Me | null) => void shown.push(m);
const answer = (status: number, body: unknown) => {
  const f = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => Response.json(body, { status }));
  vi.stubGlobal("fetch", f);
  return f;
};
beforeEach(() => { shown = []; });
afterEach(() => vi.unstubAllGlobals());

describe("account menu", () => {
  test("sends only the box that was changed, and shows what the server then holds", async () => {
    // This page thinks calls are allowed; that was withdrawn in another tab.
    const f = answer(200, { ok: true, consentContact: false, consentAlerts: true });
    expect(await changeConsent(me, { alerts: true }, setMe)).toBe("");
    expect(JSON.parse(String(f.mock.calls[0][1].body))).toEqual({ alerts: true });
    expect(shown.at(-1)).toEqual({ ...me, consentContact: false, consentAlerts: true });
  });

  test.each([403, 429, 500])("a choice refused with %i goes back to how it was, with an error", async (status) => {
    answer(status, { error: "No." });
    expect(await changeConsent(me, { contact: false }, setMe)).toBe("Your choice was not saved. No.");
    expect(shown.at(-1)).toEqual(me);
  });

  test("signing out or deleting that failed does not look done", async () => {
    answer(500, { error: "No." });
    expect(await leave("logout", setMe)).toMatch(/still signed in/);
    expect(await leave("delete", setMe)).toMatch(/was not deleted/);
    vi.stubGlobal("fetch", async () => new Response("<html>Too many requests</html>", { status: 429 }));
    expect(await leave("delete", setMe)).toMatch(/was not deleted/);
    vi.stubGlobal("fetch", async () => { throw new Error("offline"); });
    expect(await leave("delete", setMe)).toMatch(/Could not reach/);
    expect(shown).toEqual([]);
    answer(200, { ok: true });
    expect(await leave("delete", setMe)).toBe("");
    expect(shown).toEqual([null]);
  });
});

describe("staff pages stay apart from the analytics scripts", () => {
  const html = async (node: React.ReactNode) => new Response((await prerender(node)).prelude as ReadableStream).text();
  const links = (page: string) =>
    [...page.matchAll(/<a ([^>]*)>/g)].map((m) => ({ inApp: m[1].includes("data-in-app"), href: /href="([^"]*)"/.exec(m[1])![1] }));

  test("links between public and staff pages load the page afresh", async () => {
    path = "/projects/x";
    const foot = links(await html(<Footer />));
    expect(foot.find((l) => l.href === "/desk")?.inApp).toBe(false);
    expect(foot.find((l) => l.href === "/about")?.inApp).toBe(true);
    const head = <AuthProvider><Header name="N" /></AuthProvider>;
    expect(links(await html(head)).every((l) => l.inApp)).toBe(true);
    // Staff pages have a menu of their own.
    for (path of ["/desk", "/admin", "/admin/projects"]) expect(links(await html(head))).toEqual([]);
  });

  test("the scripts are not put on staff pages", async () => {
    expect(["/desk", "/desk?lead=1", "/admin", "/admin/areas", "/", "/desktop", null].map(isStaffPath)).toEqual([true, true, true, true, false, false, false]);
    path = "/admin/projects";
    expect(await html(<Analytics googleTag="G" clarity="C" />)).not.toContain("script");
  });

  test("the desk and admin roots are masked", async () => {
    const { default: AdminLayout } = await import("@/app/admin/layout");
    const { default: DeskPage } = await import("@/app/desk/page");
    const { call } = await import("../helpers");
    const roots = async () => {
      const pages = [() => AdminLayout({ children: "x" }), () => DeskPage({ searchParams: Promise.resolve({}) })];
      const out = [];
      for (const page of pages) out.push((await call(async () => new Response(await html(await page())))).text.replace(/^(<link[^>]*>)+/, "")); // the logo is fetched early, by a tag that goes in the head
      return out;
    };
    for (const page of await roots()) expect(page).toMatch(/^<main[^>]* data-clarity-mask="true"/);
    await q("insert into staff (email, name, role) values ('a@example.com', 'A', 'admin')");
    vi.stubEnv("STAFF_DEV_EMAIL", "a@example.com");
    const signedIn = await roots();
    vi.unstubAllEnvs();
    for (const page of signedIn) expect(page).toMatch(/^<div[^>]* data-clarity-mask="true"/);
  });
});
