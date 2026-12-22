import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { POST as preview } from "@/app/api/admin/spreadsheet/route";
import { POST as apply } from "@/app/api/admin/spreadsheet/[id]/route";
import { GET as template } from "@/app/api/admin/spreadsheet/template/route";
import { adminProject } from "@/lib/catalog";
import { q } from "@/lib/db";
import { call, freshDb } from "../helpers";
import { importOwned, sample, send, signIn, upload } from "./helpers";

let slug: string;
beforeEach(async () => {
  await freshDb();
  await signIn("data");
  slug = await sample();
});
afterEach(() => vi.unstubAllEnvs());

const look = async (text: string, name = "sheet.csv") => send(preview, { body: upload(text, name) });
const confirm = (id: string) => send(apply, { params: { id } });
const state = async () =>
  JSON.stringify(await Promise.all(["projects", "project_staff", "phases", "configurations", "price_points", "catalogue_changes", "audit"].map((t) => q(`select * from ${t} order by 1`))));

test("the preview changes nothing, and confirming applies exactly what it showed", async () => {
  const [before, register] = [await state(), await importOwned()];
  const r = await look(
    `slug,maharera_no,name,developer,area,rate_per_sqft,price_source,flats,amenities\r\n${slug},,,,,"11,111",Cost sheet,2|700|7700000|21000,-\r\n,P52000099999,"New, Towers",New Homes,Ulwe,,,,\r\n`,
  );
  expect(r.status, r.text).toBe(200);
  expect(r.json).toMatchObject({ errors: 0, rows: [{ line: 2, action: "change", slug }, { line: 3, action: "create", slug: "new-towers-ulwe" }] });
  expect(r.json.rows[0].changes).toContainEqual(expect.objectContaining({ field: "rate_per_sqft", to: 11111 }));
  expect(await state()).toBe(before);

  const done = await confirm(r.json.id);
  expect(done.json).toEqual({ created: 1, changed: 1 });
  expect(await adminProject(slug)).toMatchObject({ ratePerSqft: 11111, amenities: [], configs: [{ bhk: 2, carpet: 700, price: 7700000, rent: 21000 }] });
  expect(await adminProject("new-towers-ulwe")).toMatchObject({ name: "New, Towers", tier: "held", published: false, reraNo: "P52000099999", node: "ulwe" });
  expect((await q("select 1 from price_points where source = 'Cost sheet'")).length).toBe(1);
  expect((await q("select field from catalogue_changes where field = 'ratePerSqft'")).length).toBe(1);
  expect((await q("select 1 from audit where action = 'sheet_apply'")).length).toBe(1);
  expect(await importOwned()).toBe(register);
  expect((await confirm(r.json.id)).status).toBe(409); // once only
});

test("a bad row is explained and stops the whole sheet", async () => {
  const before = await state();
  const r = await look(`slug,towers,status,description\n${slug},4,,\nno-such-place,3,,\n,3,,\nsahyadri-greens-panvel,many,finished,<b>x</b>\nsahyadri-greens-panvel,many,finished,\n${slug},5,,\nhillcrest-kharghar,=1+1,,\n`);
  expect(r.json.rows.map((x: { action: string }) => x.action)).toEqual(["change", "error", "error", "error", "error", "error", "error"]);
  expect(r.json.rows[4].errors).toHaveLength(2); // both mistakes at once
  expect(r.json.rows[5].errors[0]).toMatch(/same project as row 2/);
  expect(r.json.rows[6].errors[0]).toMatch(/formula/);
  expect((await confirm(r.json.id)).status).toBe(409);
  expect(await state()).toBe(before);
});

test("a second rate for the same day says where it can be corrected", async () => {
  const first = await look(`slug,rate_per_sqft,price_source\n${slug},11111,Cost sheet\n`);
  expect((await confirm(first.json.id)).status).toBe(200);
  const again = await look(`slug,rate_per_sqft,price_source\n${slug},11222,Cost sheet\n`);
  expect(again.json.rows[0].errors[0]).toMatch(/on the project's page in admin/);
});

test("a preview cannot be applied after the catalogue moves, or by someone else", async () => {
  const r = await look(`slug,towers\n${slug},44\n`);
  await signIn("admin");
  expect((await confirm(r.json.id)).status).toBe(404);
  await signIn("data");
  await q("update project_staff set towers = 43 where project_id = (select id from projects where slug = $1)", [slug]);
  expect((await confirm(r.json.id)).status).toBe(409);
  expect((await adminProject(slug))!.towers).toBe(43);
});

test("files that are not what they should be are refused", async () => {
  for (const [text, name] of [["slug,colour\nx,red\n", "a.csv"], ["", "a.csv"], ["slug\n", "a.csv"], ["slug\nx", "a.pdf"], ["PK\x03\x04 not a zip", "a.xlsx"], ['slug\n"x', "a.csv"]])
    expect([name, (await look(text, name)).status]).not.toEqual([name, 200]);
  expect((await look(`slug\n${"x\n".repeat(501)}`)).json.error).toMatch(/500 rows/);
  expect((await look(`slug\n${"x".repeat(1024 * 1024 + 10)}`)).status).toBe(413);
});

test("the template is read back with every column known", async () => {
  const csv = (await call(template)).text;
  const width = csv.trim().split(",").length;
  const r = await look(`${csv}${slug}${",".repeat(width - 1)}\r\n`);
  expect(r.json.rows).toEqual([{ line: 2, action: "same", slug, name: null, changes: [], errors: [] }]);
});

/** A real .xlsx: a zip with nothing compressed, which is all this needs. */
function xlsx(sheet: string): Buffer {
  const crc = (b: Buffer) => {
    let c = ~0;
    for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0); }
    return ~c >>> 0;
  };
  const files: [string, string][] = [
    ["[Content_Types].xml", '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'],
    ["xl/workbook.xml", '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>'],
    ["xl/_rels/workbook.xml.rels", '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'],
    ["xl/worksheets/sheet1.xml", `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:B3"/><sheetData>${sheet}</sheetData></worksheet>`],
  ];
  const parts: Buffer[] = [], central: Buffer[] = [];
  let at = 0;
  for (const [name, text] of files) {
    const [n, d] = [Buffer.from(name), Buffer.from(text)];
    const head = Buffer.alloc(26);
    head.writeUInt16LE(20, 0);
    head.writeUInt32LE(crc(d), 10);
    head.writeUInt32LE(d.length, 14);
    head.writeUInt32LE(d.length, 18);
    head.writeUInt16LE(n.length, 22);
    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0);
    dir.writeUInt16LE(20, 4);
    head.copy(dir, 6);
    dir.writeUInt32LE(at, 42);
    const local = Buffer.concat([Buffer.from("504b0304", "hex"), head, n, d]);
    parts.push(local);
    central.push(dir, n);
    at += local.length;
  }
  const dir = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, dir, end]);
}
const cellOf = (ref: string, text: string) => `<c r="${ref}" t="inlineStr"><is><t>${text}</t></is></c>`;

test("an Excel file is read, and a formula in it is refused", async () => {
  const file = xlsx(
    `<row r="1">${cellOf("A1", "slug")}${cellOf("B1", "towers")}</row><row r="2">${cellOf("A2", slug)}<c r="B2"><v>9</v></c></row>` +
    `<row r="3">${cellOf("A3", "hillcrest-kharghar")}<c r="B3"><f>4+4</f><v>8</v></c></row>`,
  );
  const r = await send(preview, { body: upload(file, "sheet.xlsx") });
  expect(r.status, r.text).toBe(200);
  expect(r.json.rows[0]).toMatchObject({ action: "change", changes: [{ field: "towers", to: 9 }] });
  expect(r.json.rows[1]).toMatchObject({ action: "error", errors: [expect.stringMatching(/formula/)] });
});
