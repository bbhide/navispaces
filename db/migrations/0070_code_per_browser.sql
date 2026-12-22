-- Codes are now held per number and browser, so that someone who only knows a number can neither replace the
-- owner's code nor lock the owner out. challenge_hash is the keyed hash of a random cookie set when the code is
-- asked for. The number is a keyed hash too: a row needs to be found, never read.
-- `otps` is no longer used. It stays so that the previous release still works after a rollback; a later
-- release may drop it.
create table otp_codes (
  phone_hash text not null,
  challenge_hash text not null,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts int not null default 0,
  locked_until timestamptz,
  primary key (phone_hash, challenge_hash)
);

-- How much each network address has written today, for the daily limits on activity. The address is a keyed hash.
-- Rows older than yesterday are deleted by lib/limits.ts.
create table address_use (
  day date not null,
  ip_hash text not null,
  kind text not null,
  n int not null,
  primary key (day, ip_hash, kind)
);
