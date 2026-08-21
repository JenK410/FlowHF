create table if not exists public.flowhf_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.flowhf_user_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  state jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.flowhf_profiles enable row level security;
alter table public.flowhf_user_state enable row level security;

revoke all on public.flowhf_profiles from anon, authenticated;
revoke all on public.flowhf_user_state from anon, authenticated;
grant select, insert, update, delete on public.flowhf_profiles to authenticated;
grant select, insert, update, delete on public.flowhf_user_state to authenticated;

create policy "flowhf_profiles_select_own" on public.flowhf_profiles for select to authenticated using ((select auth.uid()) = user_id);
create policy "flowhf_profiles_insert_own" on public.flowhf_profiles for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "flowhf_profiles_update_own" on public.flowhf_profiles for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "flowhf_profiles_delete_own" on public.flowhf_profiles for delete to authenticated using ((select auth.uid()) = user_id);
create policy "flowhf_state_select_own" on public.flowhf_user_state for select to authenticated using ((select auth.uid()) = user_id);
create policy "flowhf_state_insert_own" on public.flowhf_user_state for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "flowhf_state_update_own" on public.flowhf_user_state for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "flowhf_state_delete_own" on public.flowhf_user_state for delete to authenticated using ((select auth.uid()) = user_id);

-- The dashboard's automatic-RLS trigger remains usable internally, but is not
-- callable through the exposed Data API.
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
