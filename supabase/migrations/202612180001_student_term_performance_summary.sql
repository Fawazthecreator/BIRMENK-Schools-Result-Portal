-- Calculate a student's overall term performance only when every applicable subject
-- has both CA and examination scores. Class position compares only completed
-- students in the same class and academic session. Ties share a position.
create or replace function public.student_get_term_performance_summary(target_term_id uuid)
returns table (
  total_score numeric,
  average_score numeric,
  class_position bigint,
  is_complete boolean,
  required_subject_count integer,
  principal_remark text
)
language sql
stable
security definer
set search_path = ''
as $$
  with own_enrollment as (
    select se.id, se.class_id, se.session_id, c.school_section
    from public.student_enrollments se
    join public.classes c on c.id = se.class_id
    join public.profiles p on p.id = se.student_id
    join public.terms t on t.id = target_term_id and t.session_id = se.session_id
    join public.student_term_reports report on report.enrollment_id = se.id
      and report.term_id = target_term_id and report.status = 'published'
    where se.student_id = auth.uid()
      and p.role = 'student'
      and coalesce(p.is_active, true)
    order by se.created_at desc
    limit 1
  ),
  cohort as (
    select se.id as enrollment_id, se.class_id, se.session_id, c.school_section
    from public.student_enrollments se
    join public.classes c on c.id = se.class_id
    join own_enrollment own on own.class_id = se.class_id and own.session_id = se.session_id
  ),
  required_subjects as (
    select e.enrollment_id, es.subject_id
    from cohort e
    join public.enrollment_subjects es on e.school_section = 'senior'
      and es.enrollment_id = e.enrollment_id
    union
    select e.enrollment_id, cs.subject_id
    from cohort e
    join public.class_subjects cs on e.school_section <> 'senior'
      and cs.class_id = e.class_id
  ),
  per_student as (
    select e.enrollment_id,
      count(rs.subject_id)::integer as required_count,
      count(rs.subject_id) filter (
        where r.ca_score is not null and r.exam_score is not null
      )::integer as completed_count,
      coalesce(sum(r.ca_score + r.exam_score) filter (
        where r.ca_score is not null and r.exam_score is not null
      ), 0)::numeric as total
    from cohort e
    left join required_subjects rs on rs.enrollment_id = e.enrollment_id
    left join public.results r on r.enrollment_id = e.enrollment_id
      and r.subject_id = rs.subject_id and r.term_id = target_term_id
    group by e.enrollment_id
  ),
  completed_students as (
    select enrollment_id, required_count, total,
      (total / nullif(required_count, 0))::numeric as average
    from per_student
    where required_count > 0 and completed_count = required_count
  ),
  own_result as (
    select ps.*, cs.average
    from per_student ps
    left join completed_students cs on cs.enrollment_id = ps.enrollment_id
    join own_enrollment own on own.id = ps.enrollment_id
  )
  select
    case when o.required_count > 0 and o.completed_count = o.required_count then o.total else null end,
    case when o.required_count > 0 and o.completed_count = o.required_count then o.average else null end,
    case when o.required_count > 0 and o.completed_count = o.required_count then
      (1 + (select count(*) from completed_students other
            where other.average > o.average))::bigint
      else null end,
    (o.required_count > 0 and o.completed_count = o.required_count),
    o.required_count,
    case when o.required_count = 0 or o.completed_count <> o.required_count then 'Pending'
      when o.average >= 80 then 'Excellent result keep it up'
      when o.average >= 70 then 'A very good result, you can always do better'
      when o.average >= 60 then 'A good result put in more effort for better grades'
      when o.average >= 50 then 'An average performance, put in more effort'
      when o.average >= 40 then 'Fair result, you can do better than this'
      else 'Performance is below average. Needs serious improvement next term.'
    end
  from own_result o;
$$;

revoke all on function public.student_get_term_performance_summary(uuid) from public, anon;
grant execute on function public.student_get_term_performance_summary(uuid) to authenticated;
