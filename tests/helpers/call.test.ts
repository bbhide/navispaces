import { after } from "next/server";
import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { beforeEach, expect, test } from "vitest";
import { GET as me } from "@/app/api/me/route";
import { q } from "@/lib/db";
import { createSession, setSessionCookie } from "@/lib/session";
import { browser, call, freshDb, resetCookies } from ".";

beforeEach(async () => {
  await freshDb();
  resetCookies();
});

test("a real route answers for a visitor and for a signed-in lead", async () => {
  expect(await call(me)).toMatchObject({ status: 200, json: { lead: null } });
  await q("insert into leads (id, phone) values ('l1', '9000000001')");
  await call(async () => {
    await setSessionCookie(await createSession(q, "l1"));
    return new Response(null, { status: 204 });
  });
  const signedIn = await call(me);
  expect(signedIn.json.lead.phone).toBe("90xxxxxx01");
  expect((await browser().call(me)).json.lead).toBeNull(); // another browser does not have it
});

test("cookies set by a handler are kept, and deleted ones go", async () => {
  const set = await call(async () => {
    (await cookies()).set("a", "1 2", { httpOnly: true, maxAge: 60 });
    return new Response(null, { status: 204, headers: { "set-cookie": "b=x%20y; Path=/; Max-Age=60; HttpOnly" } });
  });
  expect(set).toMatchObject({ status: 204, json: null, cookies: { a: "1 2", b: "x y" } });
  expect(set.setCookies).toEqual([
    { name: "a", value: "1 2", options: { httpOnly: true, maxAge: 60 } },
    { name: "b", value: "x y", options: { path: "/", maxAge: 60, httpOnly: true } },
  ]);
  const gone = await call(async (req) => {
    expect(req.cookies.get("a").value).toBe("1 2");
    (await cookies()).delete("a");
    return Response.json({});
  });
  expect(gone.cookies).toEqual({ b: "x y" });
});

test("body, query, headers and params reach the handler", async () => {
  const out = await call(
    async (req, ctx) =>
      Response.json({
        method: req.method,
        body: await req.json(),
        q: req.nextUrl.searchParams.get("q"),
        ip: (await headers()).get("x-real-ip"),
        slug: (await ctx.params).slug,
      }),
    { url: "/x?q=1", body: { a: 1 }, headers: { "x-real-ip": "10.0.0.1" }, params: { slug: "s" } },
  );
  expect(out.json).toEqual({ method: "POST", body: { a: 1 }, q: "1", ip: "10.0.0.1", slug: "s" });
});

test("redirect, notFound and after behave as in Next", async () => {
  const moved = await call(async () => redirect("/login?next=/a"));
  expect(moved.status).toBe(307);
  expect(moved.headers.get("location")).toBe("/login?next=/a");
  expect((await call(async () => notFound())).status).toBe(404);
  let ran = false;
  await call(async () => {
    after(() => {
      ran = true;
    });
    return Response.json({});
  });
  expect(ran).toBe(true);
});
