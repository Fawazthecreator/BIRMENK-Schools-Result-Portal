-- Secure, concurrency-safe account identifier allocation.
create or replace function public.admin_allocate_account_identifier(target_role text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_year text := to_char(current_date, 'YYYY');
  next_number integer;
  generated_identifier text;
begin
  if target_role not in ('student', 'teacher') then
    raise exception 'Only student and teacher identifiers can be generated.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('bms-account-id:' || current_year || ':' || target_role, 0));

  if target_role = 'student' then
    select coalesce(max(substring(p.admission_number from '^[0-9]{4}/([0-9]+)$')::integer), 0) + 1
      into next_number
      from public.profiles p
      where p.admission_number ~ ('^' || current_year || '/[0-9]+$');
    generated_identifier := current_year || '/' || lpad(next_number::text, 3, '0');
  else
    select coalesce(max(substring(p.staff_number from ('^BMS-STAFF-' || current_year || '-([0-9]+)$'))::integer), 0) + 1
      into next_number
      from public.profiles p
      where p.staff_number ~ ('^BMS-STAFF-' || current_year || '-[0-9]+$');
    generated_identifier := 'BMS-STAFF-' || current_year || '-' || lpad(next_number::text, 3, '0');
  end if;

  return generated_identifier;
end;
$$;

revoke all on function public.admin_allocate_account_identifier(text) from public, anon, authenticated;
grant execute on function public.admin_allocate_account_identifier(text) to service_role;
