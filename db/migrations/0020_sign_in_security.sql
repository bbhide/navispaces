-- Sessions now hold the SHA-256 of the token, not the token. Rows written before this cannot be converted
-- without knowing which form they are in, so everyone signs in once more.
delete from sessions;

-- Codes are kept as a keyed hash. A code lives ten minutes, so dropping the open ones costs nothing.
delete from otps;
alter table otps drop column code;
alter table otps add column code_hash text not null;
alter table otps add column locked_until timestamptz;

-- One row per code issued, for the sending limits. Number and address are keyed hashes: this table outlives
-- "delete my data" by up to two days, so that deleting an account does not reset the limits.
create table otp_sends (
  id bigserial primary key,
  phone_hash text not null,
  ip_hash text not null,
  created_at timestamptz not null default now()
);
create index otp_sends_created on otp_sends (created_at);
