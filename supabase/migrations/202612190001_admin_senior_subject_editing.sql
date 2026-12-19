-- One row per Senior student avoids the 1,000-row PostgREST cap caused by
-- returning one row for every student/subject combination. Also adds an
-- administrator-only subject editor with an audit trail and result protection.

create table if not exists public.admin_senior_subject_corrections (
  id uuid primary key default gen_random_uuid(),
  enrollment_id uuid not null,
  student_id uuid not null,
  previous_subject_ids uuid[] not null default '{}',
  resulting_subject_ids uuid[] not null default '{}',
  changed_by uuid not null,
  changed_at timestamptz not null default now()
);

revoke all on public.admin_senior_subject_corrections from public, anon, authenticated;

create or replace function public.admin_get_senior_subject_correction_students()
returns table (
  enrollment_id uuid,
  student_id uuid,
  student_name text,
  admission_number text,
  class_name text,
  department text,
  selected_subject_ids uuid[]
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
  select se.id,
         se.student_id,
         coalesce(p.full_name, p.email, 'Student'),
         p.admission_number,
         c.name,
         se.department,
         coalesce(
           array_agg(es.subject_id) filter (where es.subject_id is not null),
           '{}'::uuid[]
         )
  from public.student_enrollments se
  join public.classes c on c.id = se.class_id
  join public.academic_sessions ac on ac.id = se.session_id and ac.is_current = true
  join public.profiles p on p.id = se.student_id
  left join public.enrollment_subjects es on es.enrollment_id = se.id
  where c.school_section = 'senior'
    and p.role = 'student'
    and p.is_active = true
  group by se.id, se.student_id, p.full_name, p.email, p.admission_number,
           c.name, se.department
  order by p.full_name, c.name;
end;
$$;

create or replace function public.admin_correct_senior_student_subjects(
  target_enrollment_id uuid,
  target_subject_ids uuid[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_student_id uuid;
  target_department text;
  previous_ids uuid[] := '{}';
  final_ids uuid[] := '{}';
  required_ids uuid[] := '{}';
  removed_ids uuid[] := '{}';
begin
  if not exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'admin' and coalesce(p.is_active, true)
  ) then
    raise exception 'Administrator access required.';
  end if;

  if target_subject_ids is null or cardinality(target_subject_ids) = 0 then
    raise exception 'Select at least one Senior Secondary subject.';
  end if;

  select se.student_id, se.department
    into target_student_id, target_department
  from public.student_enrollments se
  join public.classes c on c.id = se.class_id
  join public.academic_sessions ac on ac.id = se.session_id and ac.is_current = true
  join public.profiles p on p.id = se.student_id
  where se.id = target_enrollment_id
    and c.school_section = 'senior'
    and p.role = 'student'
    and p.is_active = true
  for update of se;

  if target_student_id is null then
    raise exception 'Active Senior student enrolment not found in the current academic session.';
  end if;

  if exists (
    select 1
    from unnest(target_subject_ids) as chosen(subject_id)
    left join public.subjects s on s.id = chosen.subject_id
    where s.id is null or s.school_section <> 'senior'
  ) then
    raise exception 'Every selected subject must belong to the Senior Secondary subject list.';
  end if;

  if target_department is null or target_department not in ('science', 'arts', 'commercial') then
    raise exception 'Save a valid department before editing this student''s subjects.';
  end if;

  select coalesce(array_agg(s.id), '{}'::uuid[])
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
    raise exception 'One or more compulsory subjects are missing from the Senior Secondary subject list. Check the subject setup before saving.';
  end if;

  select coalesce(array_agg(distinct chosen.subject_id), '{}'::uuid[])
    into final_ids
  from unnest(target_subject_ids || required_ids) as chosen(subject_id);

  select coalesce(array_agg(es.subject_id), '{}'::uuid[])
    into previous_ids
  from public.enrollment_subjects es
  where es.enrollment_id = target_enrollment_id;

  select coalesce(array_agg(old_id), '{}'::uuid[])
    into removed_ids
  from unnest(previous_ids) as old(old_id)
  where not (old_id = any(final_ids));

  if exists (
    select 1
    from public.results r
    where r.enrollment_id = target_enrollment_id
      and r.subject_id = any(removed_ids)
  ) then
    raise exception 'One or more subjects you are trying to remove already have result records. Keep those subjects selected to protect the student''s results.';
  end if;

  insert into public.admin_senior_subject_corrections (
    enrollment_id, student_id, previous_subject_ids, resulting_subject_ids, changed_by
  ) values (
    target_enrollment_id, target_student_id, previous_ids, final_ids, auth.uid()
  );

  delete from public.enrollment_subjects es
  where es.enrollment_id = target_enrollment_id
    and es.subject_id = any(removed_ids);

  insert into public.enrollment_subjects (enrollment_id, subject_id, selected_by)
  select target_enrollment_id, chosen.subject_id, auth.uid()
  from unnest(final_ids) as chosen(subject_id)
  on conflict (enrollment_id, subject_id)
  do update set selected_by = excluded.selected_by, selected_at = now();
end;
$$;

revoke all on function public.admin_get_senior_subject_correction_students() from public, anon;
revoke all on function public.admin_correct_senior_student_subjects(uuid, uuid[]) from public, anon;
grant execute on function public.admin_get_senior_subject_correction_students() to authenticated;
grant execute on function public.admin_correct_senior_student_subjects(uuid, uuid[]) to authenticated;
