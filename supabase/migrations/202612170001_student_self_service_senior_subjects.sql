-- Student self-service Senior Secondary subject selection.
-- Senior-to-Senior progression copies the previous subject combination.
-- JSS-to-SS1 does not copy subjects, so the student makes a first selection.

create or replace function public.copy_senior_subjects_on_progression()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  previous_enrollment_id uuid;
  previous_department text;
begin
  if (select c.school_section from public.classes c where c.id = new.class_id) <> 'senior' then
    return new;
  end if;

  select prior.id, prior.department
    into previous_enrollment_id, previous_department
  from public.student_enrollments prior
  join public.classes prior_class on prior_class.id = prior.class_id
  join public.academic_sessions prior_session on prior_session.id = prior.session_id
  join public.academic_sessions new_session on new_session.id = new.session_id
  where prior.student_id = new.student_id
    and prior.id <> new.id
    and prior_class.school_section = 'senior'
    and (
      (new_session.starts_on is not null and prior_session.starts_on is not null and prior_session.starts_on < new_session.starts_on)
      or (new_session.starts_on is null and prior.created_at < new.created_at)
    )
  order by coalesce(prior_session.starts_on, prior.created_at::date) desc, prior.created_at desc
  limit 1;

  if previous_enrollment_id is not null and previous_department is not null then
    update public.student_enrollments
      set department = previous_department
    where id = new.id;

    insert into public.enrollment_subjects (enrollment_id, subject_id, selected_by)
    select new.id, es.subject_id, new.student_id
    from public.enrollment_subjects es
    where es.enrollment_id = previous_enrollment_id
    on conflict (enrollment_id, subject_id) do nothing;
  end if;

  return new;
end;
$$;

drop trigger if exists student_enrollment_copy_senior_subjects on public.student_enrollments;
create trigger student_enrollment_copy_senior_subjects
after insert on public.student_enrollments
for each row execute function public.copy_senior_subjects_on_progression();

-- Return the current-session student's senior subject list and saved selection.
create or replace function public.student_get_subject_selection()
returns table (
  enrollment_id uuid,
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
declare
  current_enrollment_id uuid;
  current_class_name text;
  current_department text;
begin
  if auth.uid() is null then raise exception 'Sign-in required.'; end if;

  select se.id, c.name, se.department
    into current_enrollment_id, current_class_name, current_department
  from public.student_enrollments se
  join public.classes c on c.id = se.class_id
  join public.academic_sessions ac on ac.id = se.session_id
  where se.student_id = auth.uid()
    and ac.is_current = true
    and c.school_section = 'senior'
  limit 1;

  if current_enrollment_id is null then
    return;
  end if;

  return query
  select current_enrollment_id, current_class_name, current_department,
         s.id, s.name,
         exists (
           select 1 from public.enrollment_subjects es
           where es.enrollment_id = current_enrollment_id
             and es.subject_id = s.id
         )
  from public.subjects s
  where s.school_section = 'senior'
  order by s.name;
end;
$$;

-- A student can save their own first SS1 selection only. Once a department
-- and subject combination exists, it is carried forward and cannot be reset
-- through this student-facing function.
create or replace function public.student_save_subject_selection(
  target_department text,
  target_subject_ids uuid[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_enrollment_id uuid;
  current_department text;
begin
  if auth.uid() is null then raise exception 'Sign-in required.'; end if;

  select se.id, se.department
    into current_enrollment_id, current_department
  from public.student_enrollments se
  join public.classes c on c.id = se.class_id
  join public.academic_sessions ac on ac.id = se.session_id
  where se.student_id = auth.uid()
    and ac.is_current = true
    and c.school_section = 'senior'
  limit 1;

  if current_enrollment_id is null then
    raise exception 'No Senior Secondary enrolment was found in the current academic session.';
  end if;

  if current_department is not null or exists (
    select 1 from public.enrollment_subjects es
    where es.enrollment_id = current_enrollment_id
  ) then
    raise exception 'Your subject combination is already saved. Contact the school administrator if it needs correction.';
  end if;

  if target_department not in ('science', 'arts', 'commercial') then
    raise exception 'Choose a valid department.';
  end if;
  if target_subject_ids is null or cardinality(target_subject_ids) = 0 then
    raise exception 'Select your subjects before saving.';
  end if;

  if exists (
    select 1
    from unnest(target_subject_ids) chosen(subject_id)
    left join public.subjects s on s.id = chosen.subject_id
    where s.id is null or s.school_section <> 'senior'
  ) then
    raise exception 'Every selected subject must be in the Senior Secondary subject list.';
  end if;

  if exists (
    select 1
    from public.subjects s
    where s.school_section = 'senior'
      and (
        lower(trim(s.name)) in ('mathematics', 'maths', 'english', 'english language')
        or (target_department = 'science' and lower(trim(s.name)) in ('physics', 'chemistry', 'biology'))
        or (target_department = 'arts' and lower(trim(s.name)) in ('lit', 'literature', 'literature in english', 'government'))
        or (target_department = 'commercial' and lower(trim(s.name)) in ('account', 'accounting', 'commerce'))
      )
      and not (s.id = any(target_subject_ids))
  ) then
    raise exception 'Your selection is missing one or more compulsory subjects for your department.';
  end if;

  update public.student_enrollments
    set department = target_department
  where id = current_enrollment_id;

  insert into public.enrollment_subjects (enrollment_id, subject_id, selected_by)
  select current_enrollment_id, chosen.subject_id, auth.uid()
  from (select distinct unnest(target_subject_ids) as subject_id) chosen;
end;
$$;

revoke all on function public.copy_senior_subjects_on_progression() from public, anon, authenticated;
revoke all on function public.student_get_subject_selection() from public, anon;
revoke all on function public.student_save_subject_selection(text, uuid[]) from public, anon;
grant execute on function public.student_get_subject_selection() to authenticated;
grant execute on function public.student_save_subject_selection(text, uuid[]) to authenticated;
