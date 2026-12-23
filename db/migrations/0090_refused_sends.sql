-- When the provider certainly refused a code. The row stays for the limits per address, but does not use up the
-- number's own allowance. Null for a code that went, or may have.
alter table otp_sends add column refused_at timestamptz;
