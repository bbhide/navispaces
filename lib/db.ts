import path from "node:path";
import { mkdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

/**
 * Postgres, embedded for the prototype (PGlite). The SQL is plain Postgres, so moving to a hosted
 * database means replacing this file's client and nothing else.
 */
const SCHEMA = `
create table if not exists leads (
  id text primary key,
  phone text unique not null,
  created_at timestamptz not null default now(),
  consent_contact boolean not null default false,
  consent_contact_at timestamptz,
  consent_alerts boolean not null default false,
  consent_alerts_at timestamptz,
  last_enquiry_at timestamptz,
  is_sample boolean not null default false
);
create table if not exists visitors (
  id text primary key,
  lead_id text,
  first_seen timestamptz not null default now()
);
create table if not exists events (
  id bigserial primary key,
  visitor_id text not null,
  type text not null,
  slug text,
  meta jsonb,
  created_at timestamptz not null default now()
);
create index if not exists events_visitor on events (visitor_id, created_at);
create table if not exists otps (
  phone text primary key,
  code text not null,
  expires_at timestamptz not null,
  attempts int not null default 0
);
create table if not exists sessions (
  token text primary key,
  lead_id text not null,
  created_at timestamptz not null default now()
);
create table if not exists consent_log (
  id bigserial primary key,
  lead_id text not null,
  kind text not null,
  granted boolean not null,
  wording text not null,
  created_at timestamptz not null default now()
);
`;

const g = globalThis as unknown as { __pg?: Promise<PGlite> };

async function init(): Promise<PGlite> {
  const dir = process.env.DATA_DIR ?? path.join(process.cwd(), ".data");
  mkdirSync(dir, { recursive: true });
  const pg = new PGlite(path.join(dir, "pg"));
  await pg.exec(SCHEMA);
  const { rows } = await pg.query<{ n: number }>("select count(*)::int as n from leads");
  if (rows[0].n === 0) await seed(pg);
  return pg;
}

export function db(): Promise<PGlite> {
  if (!g.__pg) g.__pg = init();
  return g.__pg;
}

export async function q<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  const pg = await db();
  const res = await pg.query<T>(text, params);
  return res.rows;
}

/** Sample leads so the sales desk is not empty in a demo. Numbers are invented and marked as samples. */
async function seed(pg: PGlite) {
  type Ev = [type: string, slug: string | null, hoursAgo: number, meta?: Record<string, unknown>];
  const leads: { phone: string; contact: boolean; alerts: boolean; enquiryHoursAgo: number | null; events: Ev[] }[] = [
    {
      phone: "9000000101",
      contact: true,
      alerts: true,
      enquiryHoursAgo: 20,
      events: [
        ["project_view", "karnala-heights-panvel", 52],
        ["long_view", "karnala-heights-panvel", 51.9],
        ["project_view", "sahyadri-greens-panvel", 51],
        ["compare", null, 50.8, { slugs: ["karnala-heights-panvel", "sahyadri-greens-panvel"] }],
        ["login", null, 50.5],
        ["cost_sheet", "karnala-heights-panvel", 50.4],
        ["project_view", "karnala-heights-panvel", 20.2],
        ["callback", "karnala-heights-panvel", 20, { channel: "call" }],
      ],
    },
    {
      phone: "9000000102",
      contact: true,
      alerts: false,
      enquiryHoursAgo: 150,
      events: [
        ["project_view", "runway-vista-ulwe", 152],
        ["investor_view", "runway-vista-ulwe", 151.8],
        ["login", null, 150],
        ["cost_sheet", "runway-vista-ulwe", 149.9],
        ["project_view", "setu-skyline-ulwe", 149],
        ["long_view", "setu-skyline-ulwe", 148.9],
      ],
    },
    {
      phone: "9000000103",
      contact: false,
      alerts: true,
      enquiryHoursAgo: null,
      events: [
        ["project_view", "hillcrest-kharghar", 30],
        ["project_view", "golf-meadow-kharghar", 29.8],
        ["compare", null, 29.5, { slugs: ["hillcrest-kharghar", "golf-meadow-kharghar"] }],
        ["login", null, 29.3],
      ],
    },
    {
      phone: "9000000104",
      contact: true,
      alerts: true,
      enquiryHoursAgo: 5,
      events: [
        ["project_view", "parkline-residences-kharghar", 6],
        ["long_view", "parkline-residences-kharghar", 5.9],
        ["login", null, 5.2],
        ["cost_sheet", "parkline-residences-kharghar", 5.1],
        ["callback", "parkline-residences-kharghar", 5, { channel: "whatsapp" }],
      ],
    },
    {
      phone: "9000000105",
      contact: false,
      alerts: false,
      enquiryHoursAgo: null,
      events: [
        ["project_view", "harbour-crest-ulwe", 75],
        ["login", null, 74.8],
      ],
    },
  ];
  for (let i = 0; i < leads.length; i++) {
    const l = leads[i];
    const id = `sample-${i + 1}`;
    const vid = `sample-visitor-${i + 1}`;
    const first = Math.max(...l.events.map((e) => e[2]));
    await pg.query(
      `insert into leads (id, phone, created_at, consent_contact, consent_contact_at, consent_alerts, consent_alerts_at, last_enquiry_at, is_sample)
       values ($1, $2, now() - make_interval(secs => $3), $4, case when $4 then now() - make_interval(secs => $3) end,
               $5, case when $5 then now() - make_interval(secs => $3) end,
               case when $6::float8 is null then null else now() - make_interval(secs => $6::float8) end, true)`,
      [id, l.phone, first * 3600, l.contact, l.alerts, l.enquiryHoursAgo === null ? null : l.enquiryHoursAgo * 3600],
    );
    await pg.query("insert into visitors (id, lead_id) values ($1, $2)", [vid, id]);
    for (const [type, slug, hoursAgo, meta] of l.events) {
      await pg.query(
        "insert into events (visitor_id, type, slug, meta, created_at) values ($1, $2, $3, $4, now() - make_interval(secs => $5))",
        [vid, type, slug, meta ? JSON.stringify(meta) : null, hoursAgo * 3600],
      );
    }
  }
}
