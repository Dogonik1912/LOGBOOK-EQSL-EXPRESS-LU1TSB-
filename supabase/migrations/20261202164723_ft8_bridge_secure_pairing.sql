-- Secure, one-time pairing and device credentials for LogBook FT8 Bridge.
-- The Edge Function uses the server-side service role; no direct client table access is granted.

create table if not exists public.ft8_bridge_pair_codes (
  id uuid primary key default gen_random_uuid(),
  callsign text not null check (callsign = upper(btrim(callsign)) and length(callsign) between 3 and 24),
  code_hash text not null unique check (length(code_hash) = 64),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  consumed_at timestamptz
);

create index if not exists ft8_bridge_pair_codes_callsign_created_idx
  on public.ft8_bridge_pair_codes (callsign, created_at desc);

create table if not exists public.ft8_bridge_devices (
  id uuid primary key default gen_random_uuid(),
  callsign text not null check (callsign = upper(btrim(callsign)) and length(callsign) between 3 and 24),
  token_hash text not null unique check (length(token_hash) = 64),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz,
  revoked_at timestamptz
);

create index if not exists ft8_bridge_devices_callsign_idx
  on public.ft8_bridge_devices (callsign);

alter table public.ft8_bridge_pair_codes enable row level security;
alter table public.ft8_bridge_devices enable row level security;

revoke all on public.ft8_bridge_pair_codes from anon, authenticated;
revoke all on public.ft8_bridge_devices from anon, authenticated;
