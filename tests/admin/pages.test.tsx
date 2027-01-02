import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import Activity from "@/app/admin/activity/page";
import Area from "@/app/admin/areas/[slug]/page";
import Areas from "@/app/admin/areas/page";
import Imports from "@/app/admin/imports/page";
import Layout from "@/app/admin/layout";
import Dashboard from "@/app/admin/page";
import Project from "@/app/admin/projects/[slug]/page";
import NewProject from "@/app/admin/projects/new/page";
import Projects from "@/app/admin/projects/page";
import Sheet from "@/app/admin/spreadsheet/page";
import Staff from "@/app/admin/staff/page";
import { setTier } from "@/lib/admin/projects";
import { q } from "@/lib/db";
import { call, freshDb } from "../helpers";
import { sample, signIn } from "./helpers";

vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh() {}, push() {} }),
  usePathname: () => "/admin/projects",
}));

let slug: string;
beforeEach(async () => {
  await freshDb();
  slug = await sample();
});
afterEach(() => vi.unstubAllEnvs());

const html = async (page: () => Promise<ReactNode>) => (await call(async () => new Response(renderToStaticMarkup(await page())))).text;
const search = (o: Record<string, string> = {}) => ({ searchParams: Promise.resolve(o) });
const at = (s: string) => ({ params: Promise.resolve({ slug: s }) });

const PAGES: [string, () => Promise<ReactNode>, RegExp][] = [
  ["dashboard", () => Dashboard(), /Ready to publish/],
  ["projects", () => Projects(search()), /Karnala Heights/],
  ["search", () => Projects(search({ search: "zzz" })), /No projects match/],
  ["new", () => NewProject(), /Add project/],
  ["project", () => Project(at("karnala-heights-panvel")), /Record a price change/],
  ["areas", () => Areas(search()), /Kharghar/],
  ["area", () => Area(at("panvel")), /Boundary/],
  ["sheet", () => Sheet(), /rate_per_sqft/],
  ["imports", () => Imports(), /Projects by area and tier/],
];
const ADMIN_ONLY: typeof PAGES = [
  ["staff", () => Staff(search()), /Add a person/],
  ["activity", () => Activity(search()), /Mandate ended/],
];

test("pages show themselves to catalogue staff only, and staff pages to admins only", async () => {
  await signIn("sales");
  for (const [name, page, sign] of [...PAGES, ...ADMIN_ONLY]) expect(await html(page), name).not.toMatch(sign);
  expect(await html(() => Layout({ children: "inside" }))).not.toMatch(/inside/);
  await signIn("data");
  for (const [name, page, sign] of PAGES) expect(await html(page), name).toMatch(sign);
  for (const [name, page, sign] of ADMIN_ONLY) expect(await html(page), name).not.toMatch(sign);
  expect(await html(() => Layout({ children: "inside" }))).not.toMatch(/\/admin\/staff/);
  await signIn("admin");
  await setTier({ email: "admin@example.com" }, slug, "held", "Mandate ended");
  for (const [name, page, sign] of [...PAGES, ...ADMIN_ONLY]) expect(await html(page), name).toMatch(sign);
  expect(await html(() => Projects(search({ tier: "held" })))).toMatch(/Held: Mandate ended/);
});

test("the project page lists what is missing, each with a link to where it is put right", async () => {
  await signIn("data");
  const page = () => html(() => Project(at(slug)));
  expect(await page()).not.toContain("Before this can be published");
  await q("update projects set published = false, position_checked = false");
  await q("delete from configurations");
  await q("update project_staff set floor_rise_from = null, parking = null, last_checked = null");
  const full = await page();
  expect(full).toContain("Before this can be published");
  for (const [text, href, name] of [["first floor with a rise", "#prices", "Flats and prices"], ["enter parking", "#prices", "Flats and prices"], ["There are no flats", "#prices", "Flats and prices"], ["position on the map", "#position", "Position"], ["last checked is missing", "#prices", "Flats and prices"]])
    expect(full, text).toMatch(new RegExp(`<li>[^<]*${text}[^<]*<a href="${href}">${name}</a></li>`));
  // Every link leads to a tab that is there.
  for (const [, id] of full.matchAll(/href="#([a-z]+)"/g)) expect(full).toContain(`id="${id}"`);

  await q("update projects set tier = 'register'");
  await q("update project_register set read_on = null");
  const register = await page();
  expect(register).toMatch(/last checked is missing\. <a href="\/admin\/imports">Imports<\/a>/);
  expect(register).not.toContain("There are no flats");
});

test("the staff list can be searched and narrowed by role", async () => {
  await signIn("data");
  await signIn("admin");
  const page = (o: Record<string, string>) => html(() => Staff(search(o)));
  expect(await page({ search: "DATA@" })).toContain("data@example.com");
  expect(await page({ search: "DATA@" })).not.toContain("admin@example.com</div>");
  expect(await page({ role: "admin" })).not.toContain("data@example.com");
  expect(await page({ role: "sales" })).toContain("Nobody matches");
});
