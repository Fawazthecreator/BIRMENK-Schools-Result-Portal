-- Class-specific subject availability and corrected Senior Secondary compulsory subjects.
-- Uses the existing class_subjects table; no duplicate subject records are created.

-- Replace mappings only for the classes covered by the school's confirmed subject rules.
delete from public.class_subjects cs
using public.classes c
where cs.class_id = c.id
  and c.name in ('Prep','Grade 1','Grade 2','Grade 3','Grade 4','Grade 5',
                 'JSS 1','JSS 2','JSS 3','SS1','SS2','SS3');

with desired(class_name, subject_name) as (
  values
  -- Prep
  ('Prep','Literacy'),('Prep','Numeracy'),('Prep','Sound practice'),
  ('Prep','Coloring'),('Prep','Social norms'),('Prep','Science'),
  ('Prep','Rhymes'),('Prep','Music'),('Prep','Health habits'),

  -- Primary Grades 1-3 (PVS is intentionally excluded)
  ('Grade 1','Mathematics'),('Grade 1','English'),('Grade 1','Literature'),
  ('Grade 1','Basic Science'),('Grade 1','RNV'),('Grade 1','Geography'),
  ('Grade 1','History'),('Grade 1','ICT'),('Grade 1','Quantitative Reasoning'),
  ('Grade 1','Verbal Reasoning'),('Grade 1','Music'),('Grade 1','Yoruba'),('Grade 1','Handwriting'),
  ('Grade 2','Mathematics'),('Grade 2','English'),('Grade 2','Literature'),
  ('Grade 2','Basic Science'),('Grade 2','RNV'),('Grade 2','Geography'),
  ('Grade 2','History'),('Grade 2','ICT'),('Grade 2','Quantitative Reasoning'),
  ('Grade 2','Verbal Reasoning'),('Grade 2','Music'),('Grade 2','Yoruba'),('Grade 2','Handwriting'),
  ('Grade 3','Mathematics'),('Grade 3','English'),('Grade 3','Literature'),
  ('Grade 3','Basic Science'),('Grade 3','RNV'),('Grade 3','Geography'),
  ('Grade 3','History'),('Grade 3','ICT'),('Grade 3','Quantitative Reasoning'),
  ('Grade 3','Verbal Reasoning'),('Grade 3','Music'),('Grade 3','Yoruba'),('Grade 3','Handwriting'),

  -- Primary Grades 4-5 (PVS included)
  ('Grade 4','Mathematics'),('Grade 4','English'),('Grade 4','Literature'),
  ('Grade 4','Basic Science'),('Grade 4','RNV'),('Grade 4','Geography'),
  ('Grade 4','History'),('Grade 4','ICT'),('Grade 4','Quantitative Reasoning'),
  ('Grade 4','Verbal Reasoning'),('Grade 4','Music'),('Grade 4','Yoruba'),('Grade 4','Handwriting'),('Grade 4','PVS'),
  ('Grade 5','Mathematics'),('Grade 5','English'),('Grade 5','Literature'),
  ('Grade 5','Basic Science'),('Grade 5','RNV'),('Grade 5','Geography'),
  ('Grade 5','History'),('Grade 5','ICT'),('Grade 5','Quantitative Reasoning'),
  ('Grade 5','Verbal Reasoning'),('Grade 5','Music'),('Grade 5','Yoruba'),('Grade 5','Handwriting'),('Grade 5','PVS'),

  -- JSS1 and JSS2: omit Basic Technology, Agric, SOS and Home Economics
  ('JSS 1','Basic and Intermediate Science'),('JSS 1','Business Studies'),
  ('JSS 1','Christian Religious Studies (CRS)'),('JSS 1','Civic Education'),
  ('JSS 1','Digital Technologies'),('JSS 1','English Language'),('JSS 1','History'),
  ('JSS 1','Literature in English'),('JSS 1','Mathematics'),('JSS 1','Music'),
  ('JSS 1','Physical and Health Education (PHE)'),('JSS 1','Trade Subject'),('JSS 1','Yoruba'),
  ('JSS 2','Basic and Intermediate Science'),('JSS 2','Business Studies'),
  ('JSS 2','Christian Religious Studies (CRS)'),('JSS 2','Civic Education'),
  ('JSS 2','Digital Technologies'),('JSS 2','English Language'),('JSS 2','History'),
  ('JSS 2','Literature in English'),('JSS 2','Mathematics'),('JSS 2','Music'),
  ('JSS 2','Physical and Health Education (PHE)'),('JSS 2','Trade Subject'),('JSS 2','Yoruba'),

  -- JSS3: all 17 junior subjects
  ('JSS 3','Agricultural Science'),('JSS 3','Basic and Intermediate Science'),
  ('JSS 3','Basic Technology'),('JSS 3','Business Studies'),
  ('JSS 3','Christian Religious Studies (CRS)'),('JSS 3','Civic Education'),
  ('JSS 3','Digital Technologies'),('JSS 3','English Language'),('JSS 3','History'),
  ('JSS 3','Home Economics'),('JSS 3','Literature in English'),('JSS 3','Mathematics'),
  ('JSS 3','Music'),('JSS 3','Physical and Health Education (PHE)'),
  ('JSS 3','Social Studies (SOS)'),('JSS 3','Trade Subject'),('JSS 3','Yoruba')
)
insert into public.class_subjects(class_id, subject_id)
select c.id, s.id
from desired d
join public.classes c on c.name = d.class_name
join public.subjects s on lower(trim(s.name)) = lower(trim(d.subject_name))
  and s.school_section = c.school_section
on conflict (class_id, subject_id) do nothing;

-- All Senior subjects remain available for student selection in each SS class.
insert into public.class_subjects(class_id, subject_id)
select c.id, s.id
from public.classes c
cross join public.subjects s
where c.name in ('SS1','SS2','SS3')
  and s.school_section = 'senior'
on conflict (class_id, subject_id) do nothing;

-- Teacher roster subject lookup now respects the student's exact class mapping.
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

  if section_name is null then
    raise exception 'Student enrollment not found or not assigned to you.';
  end if;

  if section_name in ('primary','junior','creche','nursery') then
    return query
    select s.id, s.name, s.school_section
    from public.class_subjects cs
    join public.student_enrollments se on se.class_id = cs.class_id
    join public.subjects s on s.id = cs.subject_id
    where se.id = target_enrollment_id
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

-- Enforce all common and department-specific compulsory SS subjects.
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

  if current_department is not null and exists (
    select 1 from public.enrollment_subjects es
    where es.enrollment_id = current_enrollment_id
  ) then
    raise exception 'Your subject combination is already saved. Contact the school administrator if it needs correction.';
  end if;

  if target_department is null or target_department not in ('science','arts','commercial') then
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
        lower(trim(s.name)) in ('economics','mathematics','english language','digital technologies','civic education','trade subject')
        or (target_department = 'science' and lower(trim(s.name)) in ('physics','chemistry','biology'))
        or (target_department = 'arts' and lower(trim(s.name)) in ('literature in english','government','yoruba','christian religious studies (crs)'))
        or (target_department = 'commercial' and lower(trim(s.name)) in ('accounting','commerce','marketing'))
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

grant execute on function public.teacher_get_student_subjects(uuid) to authenticated;
grant execute on function public.student_save_subject_selection(text, uuid[]) to authenticated;
