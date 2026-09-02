-- Keep the migration backup inaccessible to browser roles while satisfying the
-- explicit-policy security invariant. Service/database administrators retain access.
drop policy if exists "No client access to migration backup" on public.flowhf_user_state_backup_20260902;
create policy "No client access to migration backup"
on public.flowhf_user_state_backup_20260902
for all to anon, authenticated
using (false)
with check (false);
