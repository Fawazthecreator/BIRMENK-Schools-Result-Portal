-- Automatically provision the standard three terms for every academic session.
-- Existing term records and current-term selections are preserved.

create or replace function public.create_standard_terms_for_session()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.terms (session_id, name, is_current)
  values
    (new.id, 'First Term', false),
    (new.id, 'Second Term', false),
    (new.id, 'Third Term', false)
  on conflict (session_id, name) do nothing;

  return new;
end;
$$;

drop trigger if exists academic_sessions_create_standard_terms on public.academic_sessions;
create trigger academic_sessions_create_standard_terms
after insert on public.academic_sessions
for each row execute procedure public.create_standard_terms_for_session();

-- Backfill any standard terms missing from sessions that already exist.
insert into public.terms (session_id, name, is_current)
select sessions.id, standard_terms.name, false
from public.academic_sessions sessions
cross join (
  values ('First Term'::text), ('Second Term'::text), ('Third Term'::text)
) as standard_terms(name)
on conflict (session_id, name) do nothing;

-- The trigger function is only intended to run from the session insert trigger.
revoke all on function public.create_standard_terms_for_session() from public, anon, authenticated;
