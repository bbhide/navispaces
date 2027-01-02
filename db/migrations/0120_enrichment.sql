-- Enrichment: details and pictures taken from a developer's own site, added to imported projects (lib/enrich/apply.ts).

-- A picture can be shown with a permission on file, or with a credit and the address it was taken from.
-- `withdrawn` keeps it hidden either way.
alter table media add column credit text;
alter table media add column source_url text check (source_url like 'https://%');
alter table media add column withdrawn boolean not null default false;

alter table project_staff add column website text check (website like 'https://%');

-- One row per project that has been enriched. `sources` lists the pages read, the pictures already added
-- ({"image": url}, so that one staff delete does not come back) and positions still to be looked at ({"position": {...}}).
create table project_enrichment (
  project_id int primary key references projects (id) on delete cascade,
  batch text,
  sources jsonb not null default '[]',
  enriched_at timestamptz not null default now()
);
