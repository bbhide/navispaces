import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, test } from "vitest";

const read = (file: string) => readFileSync(new URL(`../../integrations/rera-inspector/${file}`, import.meta.url), "utf8");
const FILING = "getProjectGeneralDetailsByProjectId";
let db: PGlite;

beforeAll(async () => {
  db = new PGlite();
  // The source tables as the fixture's generator declares them.
  await db.exec(/create table projects[\s\S]*?`\);/.exec(read("fixture/generate.mjs"))![0].replace("`);", ""));
  await db.exec(read("extract_v1.sql"));
});
afterAll(() => db.close());

test("registration_date is a date, taken from the filing only when that holds a real one", async () => {
  const { rows: [type] } = await db.query<{ t: string }>("select data_type as t from information_schema.columns where table_name = 'navispaces_extract_v1_phases' and column_name = 'registration_date'");
  expect(type.t).toBe("date");
  const cases: [string | null, string | null][] = [
    ["2024-02-29T00:00:00", "2024-02-29"], ["2023-02-29", null], ["2023-13-01", null], ["2023-04-31", null], ["15/04/2020", null], ["", null], [null, null],
  ];
  for (const [i, [text]] of cases.entries()) {
    await db.query("insert into projects (project_id, registration_no, name, location, district, pincode, locality) values ($1, $2, 'x', 'Panvel', 'Raigarh', '410210', 'Kharghar')", [i, `P${i}`]);
    await db.query("insert into project_details (project_id, api_name, payload) values ($1, $2, $3)", [i, FILING, JSON.stringify({ reraRegistrationDate: text })]);
  }
  const { rows } = await db.query<{ d: string | null }>("select registration_date::text as d from navispaces_extract_v1_phases order by rera_project_id");
  expect(rows.map((r) => r.d)).toEqual(cases.map(([, want]) => want));
});

test("a filing that failed locally does not keep out the backup's good copy", async () => {
  await db.exec("delete from project_details; create table old_details (like project_details)");
  const merge = /insert into project_details select[\s\S]*?;/.exec(read("export-from-backup.sh"))![0];
  await db.exec(`
    insert into project_details values (1, 'a', false, null, now()), (2, 'a', true, '"local"', now());
    insert into old_details values (1, 'a', true, '"backup"', now()), (2, 'a', true, '"backup"', now());
    ${merge}`);
  const { rows } = await db.query("select project_id, payload from project_details where ok order by project_id");
  expect(rows).toEqual([{ project_id: 1, payload: "backup" }, { project_id: 2, payload: "local" }]);
});
