-- The catalogue: nodes, projects and everything a project page shows.
--
-- WHO WRITES WHAT. Two writers, two sets of tables, so that a re-import cannot overwrite what staff entered:
--
--   The MahaRERA import writes ONLY   project_register, phase_register, register_configurations, registered_prices
--   Staff (admin, spreadsheet) write  project_staff, configurations, price_points, media
--   Either may create a row in        projects, phases   (identity: slug, node, tier, registration number)
--
-- An import may create a project or a phase, may set `tier` and `held_reason` on one, and may add a phase to one.
-- It must not touch projects.published, lat, lon, position_checked, or phases.name and phases.qr_url.
--
-- READING. lib/catalog.ts merges the two sides into one Project. For a fact both can hold, the staff value wins
-- when it is not null; clearing it brings the register's value back. A null always means "not known".
--
-- Money is whole rupees. Areas are sq ft of carpet. Rates are rupees per sq ft of carpet.

create table nodes (
  slug text primary key,
  name text not null,
  lat double precision not null,
  lon double precision not null,
  boundary jsonb, -- GeoJSON Polygon or MultiPolygon, [lon, lat]. A project belongs to the node its checked position falls in
  published boolean not null default false,
  sort int not null default 100,
  created_at timestamptz not null default now()
);

insert into nodes (slug, name, lat, lon, published, sort) values
  ('panvel', 'Panvel', 18.9945, 73.114, true, 1),
  ('kharghar', 'Kharghar', 19.047, 73.071, true, 2),
  ('ulwe', 'Ulwe', 18.975, 73.026, true, 3);

create table projects (
  id int generated always as identity primary key,
  slug text unique not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  node text references nodes (slug),
  tier text not null default 'held' check (tier in ('full', 'register', 'held')),
  held_reason text, -- why it is held, in words staff can read
  published boolean not null default false, -- staff's switch. lib/publish.ts can still keep the page hidden
  sample boolean not null default false, -- invented, for demos and tests
  lat double precision, -- the checked pin. Null: use the register's geocoded one, which is not to be trusted yet
  lon double precision,
  position_checked boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(), -- last change to anything the page shows; kept by triggers below
  check ((lat is null) = (lon is null))
);
create index projects_node on projects (node);
create index projects_public on projects (tier) where published;

-- An old address and the project it now belongs to. The old page answers with a permanent redirect.
create table slug_aliases (
  slug text primary key,
  project_id int not null references projects (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index slug_aliases_project on slug_aliases (project_id);

-- Written by the import only.
create table project_register (
  project_id int primary key references projects (id) on delete cascade,
  name text,
  developer text, -- the brand buyers know, not the company that filed
  status text check (status in ('new-launch', 'under-construction', 'ready')),
  possession date,
  towers int,
  floors int,
  units int,
  lat double precision, -- geocoded
  lon double precision,
  price_source text, -- where the registered prices come from. Needed before a Register page can be public
  record_url text, -- this project's page on RERA Inspector
  read_on date -- when the register was last read; this is the "last checked" date of a Register page
);

-- Written by staff only. The first block overrides the register; the rest exists nowhere else.
create table project_staff (
  project_id int primary key references projects (id) on delete cascade,
  name text,
  developer text,
  status text check (status in ('new-launch', 'under-construction', 'ready')),
  possession date,
  towers int,
  floors int,
  units int,

  rate_per_sqft int,
  floor_rise int, -- per sq ft per floor
  floor_rise_from int, -- the first floor it applies to
  parking int,
  other_charges int,
  maintenance_per_sqft double precision, -- a month
  amenities jsonb not null default '[]',
  description text,
  tour3d boolean not null default false,
  price_source text,
  last_checked date -- when a person last checked the prices. An import never moves it
);

-- One row per MahaRERA registration. A project often has several.
create table phases (
  id int generated always as identity primary key,
  project_id int not null references projects (id) on delete cascade,
  rera_no text unique,
  name text, -- staff's name for it, such as "Phase 2"
  qr_url text, -- staff's: where the QR code points, when the register's is missing or wrong
  sort int not null default 0
);
create index phases_project on phases (project_id);

-- Written by the import only.
create table phase_register (
  phase_id int primary key references phases (id) on delete cascade,
  name text,
  promoter text, -- the company that filed
  qr_url text, -- the record on maharera.maharashtra.gov.in that the QR code opens
  registered_on date,
  possession date,
  possession_history jsonb not null default '[]', -- [{"date": "2027-06-30", "recordedOn": "2024-02-11"}], oldest first
  towers int,
  floors int,
  units int,
  sold int,
  progress_pct double precision check (progress_pct between 0 and 100),
  read_on date
);

-- Written by the import only: the unit mix as filed.
create table register_configurations (
  id int generated always as identity primary key,
  phase_id int not null references phases (id) on delete cascade,
  bhk int not null, -- 0 for a studio
  carpet double precision not null,
  units int,
  sold int,
  unique (phase_id, bhk, carpet)
);

-- Written by the import only: what buyers paid, by quarter, from registered agreements.
create table registered_prices (
  project_id int not null references projects (id) on delete cascade,
  quarter date not null, -- its first day
  rate int not null, -- the middle rate
  sales int not null, -- how many agreements it rests on
  primary key (project_id, quarter)
);

-- Written by staff only: flats on sale, with asking prices.
create table configurations (
  id int generated always as identity primary key,
  project_id int not null references projects (id) on delete cascade,
  bhk int not null,
  carpet double precision not null check (carpet > 0),
  price int not null check (price > 0), -- base agreement value on a low floor
  rent int, -- a month, expected
  sort int not null default 0
);
create index configurations_project on configurations (project_id);

-- Written by staff only: the asking rate on a date. A price change adds a row; it does not edit one.
create table price_points (
  id int generated always as identity primary key,
  project_id int not null references projects (id) on delete cascade,
  on_date date not null,
  rate int not null check (rate > 0),
  source text not null,
  unique (project_id, on_date)
);

-- Written by staff only.
create table media (
  id int generated always as identity primary key,
  project_id int not null references projects (id) on delete cascade,
  kind text not null check (kind in ('photo', 'render', 'plan', 'brochure', 'video')),
  url text not null,
  alt text not null,
  permission text, -- who allowed its use, and when. Not shown to the public until this is filled
  width int,
  height int,
  sort int not null default 0,
  created_at timestamptz not null default now()
);
create index media_project on media (project_id);

-- Stations, schools and so on, from OpenStreetMap.
create table places (
  id int generated always as identity primary key,
  name text not null,
  kind text not null check (kind in ('station', 'school', 'college', 'hospital', 'mall')),
  lat double precision not null,
  lon double precision not null,
  mode text check (mode in ('rail', 'metro')),
  line text -- harbour, uran, metro1; "other" has no suburban trains
);

-- Distances to major roads and drive times into Mumbai, worked out by scripts/make_connectivity.py.
create table project_connectivity (
  project_id int primary key references projects (id) on delete cascade,
  roads jsonb not null default '{}', -- {"nh48": 1.3} km
  drives jsonb not null default '[]' -- [{to, name, km, min, via}]
);

-- The locality rate by year, for the price chart and node pages.
create table node_rates (
  node text not null references nodes (slug) on delete cascade,
  year int not null,
  rate int not null,
  source text not null,
  sample boolean not null default false,
  primary key (node, year)
);

-- What changed, for alerts and for "what moved since I last looked". Write it with logChanges() in lib/catalog.ts.
create table catalogue_changes (
  id int generated always as identity primary key,
  project_id int not null references projects (id) on delete cascade,
  field text not null, -- as named in the read model: "possession", "ratePerSqft", "status"
  old text,
  new text,
  source text not null, -- "import", or "staff:<email>"
  at timestamptz not null default now()
);
create index catalogue_changes_at on catalogue_changes (at);
create index catalogue_changes_project on catalogue_changes (project_id, at);

-- projects.updated_at feeds the sitemap's modified dates, so it moves only when something shown has changed.
-- A nightly import that finds nothing new moves read_on and nothing else, and must not count.
create function touch_project_row() returns trigger language plpgsql as $$
begin
  if to_jsonb(new) - 'updated_at' is distinct from to_jsonb(old) - 'updated_at' then
    new.updated_at := now();
  end if;
  return new;
end $$;
create trigger projects_touch before update on projects for each row execute function touch_project_row();

create function touch_project() returns trigger language plpgsql as $$
declare
  r jsonb;
  pid int;
begin
  if tg_op = 'UPDATE' and to_jsonb(new) - 'read_on' = to_jsonb(old) - 'read_on' then
    return null;
  end if;
  r := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  pid := coalesce((r ->> 'project_id')::int, (select project_id from phases where id = (r ->> 'phase_id')::int));
  update projects set updated_at = now() where id = pid;
  return null;
end $$;

do $$
declare
  t text;
begin
  foreach t in array array['project_register', 'project_staff', 'phases', 'phase_register', 'register_configurations',
                           'registered_prices', 'configurations', 'price_points', 'media'] loop
    execute format('create trigger %I after insert or update or delete on %I for each row execute function touch_project()',
                   t || '_touch', t);
  end loop;
end $$;
