-- Admin workflow improvements: early-years sections, safe profile editing,
-- and atomic class-wide publish / reopen actions.

alter table public.classes
  drop constraint if exists classes_school_section_check;
alter table public.classes
  add constraint classes_school_section_check
  check (school_section in ('creche', 'nursery', 'primary', 'junior', 'senior'));

alter table public.subjects
  drop constraint if exists subjects_school_section_check;
alter table public.subjects
  add constraint subjects_school_section_check
  check (school_section in ('creche', 'nursery', 'primary', 'junior', 'senior'));

drop policy if exists profiles_admin_update on public.profiles;
create policy profiles_admin_update
on public.profiles
for update to authenticated
using ((select public.is_admin()))
with check ((select public.is_admin()));
grant update on public.profiles to authenticated;

create or replace function public.admin_publish_class_term_reports(
  target_class_id uuid,
  target_term_id uuid
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  enrollment_id uuid;
  published_count integer := 0;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Administrator access required';
  end if;

  if not exists (
    select 1
    from public.terms t
    join public.student_enrollments se on se.session_id = t.session_id
    where t.id = target_term_id and se.class_id = target_class_id
  ) then
    raise exception 'The selected class has no enrolments in this term session';
  end if;

  -- The existing per-student publisher validates every applicable subject.
  -- Any failure aborts this function, so no partial class publication occurs.
  for enrollment_id in
    select se.id
    from public.student_enrollments se
    join public.terms t on t.session_id = se.session_id and t.id = target_term_id
    where se.class_id = target_class_id
    order by se.created_at, se.id
  loop
    perform public.admin_publish_student_term_report(enrollment_id, target_term_id);
    published_count := published_count + 1;
  end loop;

  return published_count;
end;
$$;

create or replace function public.admin_unpublish_class_term_reports(
  target_class_id uuid,
  target_term_id uuid
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  affected_count integer := 0;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Administrator access required';
  end if;

  if not exists (
    select 1
    from public.terms t
    join public.student_enrollments se on se.session_id = t.session_id
    where t.id = target_term_id and se.class_id = target_class_id
  ) then
    raise exception 'The selected class has no enrolments in this term session';
  end if;

  update public.results r
  set status = 'draft'::public.result_status,
      published_at = null
  from public.student_enrollments se
  where se.id = r.enrollment_id
    and se.class_id = target_class_id
    and r.term_id = target_term_id;

  update public.student_term_reports str
  set status = 'draft'::public.result_status,
      published_at = null,
      updated_by = auth.uid(),
      updated_at = now()
  from public.student_enrollments se
  where se.id = str.enrollment_id
    and se.class_id = target_class_id
    and str.term_id = target_term_id;

  get diagnostics affected_count = row_count;
  return affected_count;
end;
$$;

revoke all on function public.admin_publish_class_term_reports(uuid, uuid) from public, anon;
revoke all on function public.admin_unpublish_class_term_reports(uuid, uuid) from public, anon;
grant execute on function public.admin_publish_class_term_reports(uuid, uuid) to authenticated;
grant execute on function public.admin_unpublish_class_term_reports(uuid, uuid) to authenticated;
