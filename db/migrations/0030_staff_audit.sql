-- Named staff for the desk and the admin panel, and a record of what each of them did.

create table staff (
  id serial primary key,
  email text unique not null check (email = lower(email)),
  name text not null,
  role text not null check (role in ('admin', 'sales', 'data')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- "who" is the email, not a foreign key: the record must outlive any change to the staff list.
-- Never put a phone number in "detail"; "target" is an id such as lead:<id>.
create table audit (
  id bigserial primary key,
  who text not null,
  action text not null,
  target text,
  detail jsonb,
  at timestamptz not null default now()
);
create index audit_at on audit (at);
create index audit_target on audit (target, at);
create index audit_who on audit (who, action, at);

create function refuse_change() returns trigger language plpgsql as $$
begin
  raise exception '% rows cannot be changed', tg_table_name;
end $$;

create trigger audit_append_only before update or delete on audit
  for each row execute function refuse_change();
