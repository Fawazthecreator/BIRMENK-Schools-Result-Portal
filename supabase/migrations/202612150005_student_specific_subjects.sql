-- Student-specific Senior Secondary subject combinations and class-teacher roster access.
-- Unoffered subjects are represented by the absence of an enrollment_subjects row,
-- never by a zero score. Primary and Junior students automatically take their section list.

alter table public.student_enrollments
  add column if not exists department text
  check (department is null or department in ('science', 'arts', 'commercial'));

create table if not exists public.enrollment_subjects (
  enrollment_id uuid not null references public.student_enrollments(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete restrict,
  selected_by uuid not null references public.profiles(id),
  selected_at timestamptz not null default now(),
  primary key (enrollment_id, subject_id)
);

alter table public.enrollment_subjects enable row level security;

drop policy if exists enrollment_subjects_read_staff on public.enrollment_subjects;
create policy enrollment_subjects_read_staff on public.enrollment_subjects
for select to authenticated
using (
  (select public.is_admin())
  or exists (
    select 1 from public.student_enrollments se
    where se.id = enrollment_id
      and (select public.is_assigned_teacher(se.class_id, null))
  )
);

drop policy if exists enrollment_subjects_teacher_manage on public.enrollment_subjects;
create policy enrollment_subjects_teacher_manage on public.enrollment_subjects
for all to authenticated
using (
  (select public.is_admin())
  or exists (
    select 1 from public.student_enrollments se
    where se.id = enrollment_id
      and (select public.is_assigned_teacher(se.class_id, null))
  )
)
with check (
  selected_by = (select auth.uid())
  and exists (
    select 1 from public.student_enrollments se
    where se.id = enrollment_id
      and (select public.is_assigned_teacher(se.class_id, null))
  )
);

grant select, insert, update, delete on public.enrollment_subjects to authenticated;

-- Allow blank marks while a class teacher is preparing a report.
-- A missing subject row means N/A; a selected subject with blank marks remains pending.
alter table public.results
  alter column ca_score drop not null,
  alter column ca_score drop default,
  alter column exam_score drop not null,
  alter column exam_score drop default;

create or replace function public.teacher_set_student_department(
  target_enrollment_id uuid,
  target_department text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  section_name text;
begin
  if auth.uid() is null then raise exception 'Sign-in required.'; end if;

  select c.school_section into section_name
  from public.student_enrollments se
  join public.classes c on c.id = se.class_id
  where se.id = target_enrollment_id
    and (public.is_admin() or public.is_assigned_teacher(se.class_id, null));

  if section_name is null then raise exception 'Student enrollment not found or not assigned to you.'; end if;
  if section_name <> 'senior' then raise exception 'Departments apply only to Senior Secondary students.'; end if;
  if target_department not in ('science', 'arts', 'commercial') then raise exception 'Choose a valid department.'; end if;

  update public.student_enrollments
  set department = target_department
  where id = target_enrollment_id;
end;
$$;

create or replace function public.teacher_set_student_subjects(
  target_enrollment_id uuid,
  target_subject_ids uuid[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  section_name text;
begin
  if auth.uid() is null then raise exception 'Sign-in required.'; end if;

  select c.school_section into section_name
  from public.student_enrollments se
  join public.classes c on c.id = se.class_id
  where se.id = target_enrollment_id
    and (public.is_admin() or public.is_assigned_teacher(se.class_id, null));

  if section_name is null then raise exception 'Student enrollment not found or not assigned to you.'; end if;
  if section_name <> 'senior' then raise exception 'Individual subject selection is only used for Senior Secondary students.'; end if;
  if target_subject_ids is null then raise exception 'Choose the subjects this student offers.'; end if;

  if exists (
    select 1
    from unnest(target_subject_ids) as selected(subject_id)
    left join public.subjects s on s.id = selected.subject_id
    where s.id is null or s.school_section <> 'senior'
  ) then
    raise exception 'Every selected subject must be in the Senior Secondary subject list.';
  end if;

  delete from public.enrollment_subjects where enrollment_id = target_enrollment_id;
  insert into public.enrollment_subjects (enrollment_id, subject_id, selected_by)
  select target_enrollment_id, chosen.subject_id, auth.uid()
  from (select distinct unnest(target_subject_ids) as subject_id) chosen;
end;
$$;

-- Return only the roster for classes assigned to the signed-in class teacher.
create or replace function public.teacher_get_class_roster()
returns table (
  enrollment_id uuid,
  student_id uuid,
  student_name text,
  admission_number text,
  class_id uuid,
  class_name text,
  school_section text,
  department text,
  session_id uuid
)
language sql
security definer
set search_path = ''
as $$
  select se.id, p.id, p.full_name, p.admission_number,
         c.id, c.name, c.school_section, se.department, se.session_id
  from public.student_enrollments se
  join public.profiles p on p.id = se.student_id
  join public.classes c on c.id = se.class_id
  where public.is_assigned_teacher(c.id, null)
    and p.is_active = true
  order by c.name, p.full_name;
$$;

-- Return the actual offered list: all section subjects for Primary/Junior,
-- and the individually selected subjects for a Senior student.
create or replace function public.teacher_get_student_subjects(target_enrollment_id uuid)
returns table (subject_id uuid, subject_name text, school_section text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  section_name text;
begin
  select c.school_section into section_name
  from public.student_enrollments se
  join public.classes c on c.id = se.class_id
  where se.id = target_enrollment_id
    and (public.is_admin() or public.is_assigned_teacher(se.class_id, null));

  if section_name is null then raise exception 'Student enrollment not found or not assigned to you.'; end if;

  if section_name in ('primary', 'junior') then
    return query
    select s.id, s.name, s.school_section
    from public.subjects s
    where s.school_section = section_name
    order by s.name;
  else
    return query
    select s.id, s.name, s.school_section
    from public.enrollment_subjects es
    join public.subjects s on s.id = es.subject_id
    where es.enrollment_id = target_enrollment_id
    order by s.name;
  end if;
end;
$$;

revoke all on function public.teacher_set_student_department(uuid, text) from public, anon;
revoke all on function public.teacher_set_student_subjects(uuid, uuid[]) from public, anon;
revoke all on function public.teacher_get_class_roster() from public, anon;
revoke all on function public.teacher_get_student_subjects(uuid) from public, anon;
grant execute on function public.teacher_set_student_department(uuid, text) to authenticated;
grant execute on function public.teacher_set_student_subjects(uuid, uuid[]) to authenticated;
grant execute on function public.teacher_get_class_roster() to authenticated;
grant execute on function public.teacher_get_student_subjects(uuid) to authenticated;
