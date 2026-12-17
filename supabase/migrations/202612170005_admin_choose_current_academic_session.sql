-- Allow an administrator to choose any existing academic session as current.
-- The change is atomic: exactly one selected session is marked current.
create or replace function public.admin_set_current_academic_session(
  target_session_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.role = 'admin'
      and coalesce(p.is_active, true)
  ) then
    raise exception 'Administrator access required.';
  end if;

  if not exists (
    select 1 from public.academic_sessions
    where id = target_session_id
  ) then
    raise exception 'The selected academic session does not exist.';
  end if;

  update public.academic_sessions
  set is_current = (id = target_session_id)
  where is_current is distinct from (id = target_session_id);
end;
$$;

revoke all on function public.admin_set_current_academic_session(uuid) from public, anon;
grant execute on function public.admin_set_current_academic_session(uuid) to authenticated;
