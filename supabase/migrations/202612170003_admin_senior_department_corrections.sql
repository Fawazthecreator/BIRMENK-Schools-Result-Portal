-- Admin-only correction workflow for saved Senior Secondary department choices.
-- Existing result rows are never deleted. Compatible electives and subjects with
-- recorded results are retained; old department-only subjects without results
-- are replaced by the new department's compulsory subjects.

create table if not exists public.admin_senior_department_corrections (
  id uuid primary key default gen_random_uuid(),
  enrollment_id uuid not null,
  student_id uuid not null,
  old_department text,
  new_department text not null,
  previous_subject_ids uuid[] not null default '{}',
  resulting_subject_ids uuid[] not null default '{}',
  changed_by uuid not null,
  changed_at timestamptz not null default now()
);

revoke all on public.admin_senior_department_corrections from public, anon, authenticated;

create or replace function public.admin_get_senior_subject_selections()
returns table (
  enrollment_id uuid,
  student_id uuid,
  student_name text,
  admission_number text,
  class_name text,
  department text,
  subject_id uuid,
  subject_name text,
  is_selected boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'admin' and coalesce(p.is_active, true)
  ) then
    raise exception 'Administrator access required.';
  end if;

  return query
  select se.id, se.student_id, coalesce(p.full_name, p.email, 'Student'),
         p.admission_number, c.name, se.department, s.id, s.name,
         exists (
           select 1 from public.enrollment_subjects es
           where es.enrollment_id = se.id and es.subject_id = s.id
         )
  from public.student_enrollments se
  join public.classes c on c.id = se.class_id
  join public.academic_sessions ac on ac.id = se.session_id and ac.is_current = true
  join public.profiles p on p.id = se.student_id
  cross join public.subjects s
  where c.school_section = 'senior'
    and s.school_section = 'senior'
  order by p.full_name, c.name, s.name;
end;
$$;

create or replace function public.admin_correct_senior_student_department(
  target_enrollment_id uuid,
  target_department text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_student_id uuid;
  old_department text;
  previous_ids uuid[] := '{}';
  final_ids uuid[] := '{}';
  required_ids uuid[] := '{}';
  preserved_ids uuid[] := '{}';
begin
  if not exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'admin' and coalesce(p.is_active, true)
  ) then
    raise exception 'Administrator access required.';
  end if;

  if target_department is null or target_department not in ('science', 'arts', 'commercial') then
    raise exception 'Choose a valid Senior Secondary department.';
  end if;

  select se.student_id, se.department
    into target_student_id, old_department
  from public.student_enrollments se
  join public.classes c on c.id = se.class_id
  join public.academic_sessions ac on ac.id = se.session_id and ac.is_current = true
  where se.id = target_enrollment_id and c.school_section = 'senior'
  for update of se;

  if target_student_id is null then
    raise exception 'Senior student enrolment not found in the current academic session.';
  end if;

  if old_department = target_department then
    raise exception 'The student is already assigned to that department.';
  end if;

  select coalesce(array_agg(es.subject_id), '{}')
    into previous_ids
  from public.enrollment_subjects es
  where es.enrollment_id = target_enrollment_id;

  -- Keep common subjects, electives, and any subject with an existing result.
  -- Remove only the old department-specific compulsory subjects that have no
  -- recorded result, so a mistaken department can be corrected cleanly.
  select coalesce(array_agg(es.subject_id), '{}')
    into preserved_ids
  from public.enrollment_subjects es
  join public.subjects s on s.id = es.subject_id
  where es.enrollment_id = target_enrollment_id
    and (
      lower(trim(s.name)) not in (
        'physics','chemistry','biology',
        'literature in english','government','yoruba','christian religious studies (crs)',
        'accounting','commerce','marketing'
      )
      or exists (
        select 1 from public.results r
        where r.enrollment_id = target_enrollment_id
          and r.subject_id = es.subject_id
      )
    );

  select coalesce(array_agg(s.id), '{}')
    into required_ids
  from public.subjects s
  where s.school_section = 'senior'
    and (
      lower(trim(s.name)) in (
        'economics','mathematics','maths','english','english language',
        'digital technologies','civic education','trade subject'
      )
      or (target_department = 'science' and lower(trim(s.name)) in ('physics','chemistry','biology'))
      or (target_department = 'arts' and lower(trim(s.name)) in ('literature in english','government','yoruba','christian religious studies (crs)'))
      or (target_department = 'commercial' and lower(trim(s.name)) in ('accounting','commerce','marketing'))
    );

  if cardinality(required_ids) < 9 then
    raise exception 'One or more compulsory subjects are missing from the Senior Secondary subject list. Ask the administrator to check the subject setup.';
  end if;

  select coalesce(array_agg(distinct chosen_id), '{}')
    into final_ids
  from unnest(preserved_ids || required_ids) as chosen(chosen_id);

  insert into public.admin_senior_department_corrections (
    enrollment_id, student_id, old_department, new_department,
    previous_subject_ids, resulting_subject_ids, changed_by
  ) values (
    target_enrollment_id, target_student_id, old_department, target_department,
    previous_ids, final_ids, auth.uid()
  );

  update public.student_enrollments
  set department = target_department
  where id = target_enrollment_id;

  delete from public.enrollment_subjects es
  where es.enrollment_id = target_enrollment_id
    and not (es.subject_id = any(final_ids));

  insert into public.enrollment_subjects (enrollment_id, subject_id, selected_by)
  select target_enrollment_id, chosen.subject_id, auth.uid()
  from unnest(final_ids) as chosen(subject_id)
  on conflict (enrollment_id, subject_id) do nothing;
end;
$$;

revoke all on function public.admin_get_senior_subject_selections() from public, anon;
revoke all on function public.admin_correct_senior_student_department(uuid, text) from public, anon;
grant execute on function public.admin_get_senior_subject_selections() to authenticated;
grant execute on function public.admin_correct_senior_student_department(uuid, text) to authenticated;


-- Senior subject combinations are student-managed before first save and
-- administrator-managed after save. Class teachers retain read-only access.
drop policy if exists enrollment_subjects_teacher_manage on public.enrollment_subjects;
drop policy if exists enrollment_subjects_admin_manage on public.enrollment_subjects;
create policy enrollment_subjects_admin_manage on public.enrollment_subjects
for all to authenticated
using ((select public.is_admin()))
with check ((select public.is_admin()));

revoke all on function public.teacher_set_student_department(uuid, text) from public, anon, authenticated;
revoke all on function public.teacher_set_student_subjects(uuid, uuid[]) from public, anon, authenticated;
