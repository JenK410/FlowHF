-- FlowHF onboarding persistence. Additive and backwards-compatible.
-- Existing JSON state remains the source of truth during rollout and is backed up
-- before metadata is backfilled. No user records are deleted.
create table if not exists public.flowhf_user_state_backup_20260902
  (like public.flowhf_user_state including all);

insert into public.flowhf_user_state_backup_20260902
select * from public.flowhf_user_state
on conflict (user_id) do nothing;

alter table public.flowhf_user_state
  add column if not exists onboarding_completed boolean not null default false,
  add column if not exists onboarding_step smallint not null default 1,
  add column if not exists state_version bigint not null default 0;

alter table public.flowhf_user_state
  drop constraint if exists flowhf_user_state_onboarding_step_check;
alter table public.flowhf_user_state
  add constraint flowhf_user_state_onboarding_step_check
  check (onboarding_step between 1 and 20);

update public.flowhf_user_state
set
  onboarding_completed = coalesce((state->>'onboardingCompleted')::boolean,
                                  (state->>'onboarded')::boolean,
                                  false),
  onboarding_step = greatest(1, least(20,
    coalesce(nullif(state->>'onboardingStep','')::integer, 1))),
  state_version = greatest(state_version,
    (extract(epoch from coalesce(updated_at, now())) * 1000)::bigint);

alter table public.flowhf_user_state_backup_20260902 enable row level security;
revoke all on public.flowhf_user_state_backup_20260902 from anon, authenticated;

grant select, insert, update, delete on public.flowhf_user_state to authenticated;

