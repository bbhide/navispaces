import { prerender } from "react-dom/static";
import { afterEach, expect, test, vi } from "vitest";
import { blocks, problems } from "./structured";

vi.mock("next/font/local", () => ({ default: () => ({ variable: "font", className: "font" }) }));
vi.mock("next/navigation", async (original) => ({ ...(await original<typeof import("next/navigation")>()), useRouter: () => ({ push() {} }), usePathname: () => "/" }));

afterEach(() => vi.unstubAllEnvs());

/** The layout as a build with this setting would have it. */
async function built(live: string) {
  vi.stubEnv("SITE_LIVE", live);
  vi.resetModules();
  const layout = await import("@/app/layout");
  const { prelude } = await prerender(layout.default({ children: "page" }));
  return { robots: layout.metadata.robots, html: await new Response(prelude as ReadableStream).text() };
}

test("before launch every page is noindex and carries the prototype banner", async () => {
  for (const value of ["", "0", "true"]) {
    const { robots, html } = await built(value);
    expect(robots).toEqual({ index: false, follow: false });
    expect(html).toContain("Prototype with sample data");
  }
});

test("a build with SITE_LIVE=1 is open and has no banner", async () => {
  const { robots, html } = await built("1");
  expect(robots).toMatchObject({ index: true, follow: true });
  expect(html).not.toContain("Prototype");
  expect(blocks(html)).toHaveLength(2);
  for (const b of blocks(html)) expect(problems(b)).toEqual([]);
});
