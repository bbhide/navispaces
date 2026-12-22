-- The import of MahaRERA registrations from RERA Inspector (lib/import), and the review of map positions.

-- One row each time the import is started, dry runs included. A dry run changes nothing but this.
create table import_runs (
  id int generated always as identity primary key,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  started_by text not null, -- "script", or a staff email
  dry_run boolean not null default false,
  status text not null default 'running' check (status in ('running', 'done', 'refused', 'failed')),
  refused_reason text, -- why it was refused or failed
  extract_at timestamptz, -- when RERA Inspector wrote the extract
  registrations int, -- good rows in phases.ndjson. The next run is refused if it falls by more than 10%
  created int, -- registrations, as are the next two
  changed int,
  unchanged int,
  bad int, -- rows in any file that failed the checks
  projects_created int,
  prices_changed int,
  bad_rows jsonb not null default '[]', -- the first 100: [{"file", "line", "why"}]
  notes jsonb not null default '[]'
);
-- Two at once would trip over each other.
create unique index import_runs_one on import_runs (status) where status = 'running';

-- Written by the import only: each registration as the extract gave it. The tier and position rules read this.
create table register_filings (
  phase_id int primary key references phases (id) on delete cascade,
  facts jsonb not null
);

-- What the import made of each project's position, and what staff decided. Accepting one is what sets
-- projects.lat, lon and position_checked; the import never does.
create table position_reviews (
  project_id int primary key references projects (id) on delete cascade,
  lat double precision, -- null: the register gives no usable point, only a pincode, or nothing
  lon double precision,
  node text references nodes (slug), -- the node it seems to be in
  state text not null default 'waiting' check (state in ('trusted', 'waiting', 'accepted', 'rejected')),
  code text, -- why it is not trusted: see TRUST in lib/import/rules.ts
  reason text, -- the same in words
  decided_by text,
  decided_at timestamptz,
  check ((lat is null) = (lon is null))
);
create index position_reviews_state on position_reviews (state, code);

-- An outline counts for nothing until a person has looked at it on a map and confirmed it.
alter table nodes
  add column boundary_status text not null default 'draft' check (boundary_status in ('draft', 'confirmed')),
  add column boundary_source text, -- "osm", or "staff:<email>" for one entered in admin
  add column centre_approximate boolean not null default false; -- replaced by the outline's centre on confirming

-- Null: nobody has chosen, or the import has. "staff": a person chose it, and the import leaves it alone.
alter table projects add column tier_set_by text, add column node_set_by text;
update projects set tier_set_by = case when tier <> 'held' then 'staff' end, node_set_by = case when node is not null then 'staff' end;

-- Kept by a trigger so that no admin screen has to remember it. The import says who it is with
-- set_config('navispaces.writer', 'import', true), which lasts for its transaction.
create function note_who_set() returns trigger language plpgsql as $$
begin
  if current_setting('navispaces.writer', true) is not distinct from 'import' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.tier <> 'held' then new.tier_set_by := 'staff'; end if;
    if new.node is not null then new.node_set_by := 'staff'; end if;
  else
    -- Holding a project for a reason of their own is a choice too, even where the import already held it.
    if new.tier is distinct from old.tier or new.held_reason is distinct from old.held_reason then new.tier_set_by := 'staff'; end if;
    if new.node is distinct from old.node then new.node_set_by := 'staff'; end if;
  end if;
  return new;
end $$;
-- Runs before projects_touch: triggers fire in name order.
create trigger projects_note_who before insert or update on projects for each row execute function note_who_set();

-- The filings give a range of carpet areas for each flat type. `carpet` is the smallest.
alter table register_configurations add column carpet_max double precision;

-- For a rate worked out from registered agreements, how many it rests on. Null: not from registered agreements.
alter table node_rates add column sales int;
