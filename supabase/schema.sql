create extension if not exists pgcrypto with schema extensions;

create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  profile_data jsonb not null,
  updated_at timestamptz not null default now()
);

grant select, insert, update, delete on public.profiles to authenticated;
revoke all on public.profiles from anon;
alter table public.profiles enable row level security;
create policy "Users manage their own profile" on public.profiles
  for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

create table if not exists public.shares (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  token_hash text not null unique,
  snapshot jsonb not null,
  created_at timestamptz not null default now()
);

grant select, insert, update, delete on public.shares to authenticated;
revoke all on public.shares from anon;
alter table public.shares enable row level security;
create policy "Users manage their own share" on public.shares
  for all to authenticated using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

create or replace function public.read_shared_profile(share_token text)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select s.snapshot
  from public.shares as s
  where s.token_hash = encode(extensions.digest(convert_to(share_token, 'UTF8'), 'sha256'), 'hex')
  limit 1
$$;

revoke all on function public.read_shared_profile(text) from public;
grant execute on function public.read_shared_profile(text) to anon, authenticated;
