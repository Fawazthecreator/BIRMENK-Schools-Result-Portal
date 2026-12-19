-- Allow partial publication and calculate performance from assessments actually entered.
-- A lone CA is converted from /40 to a percentage; a lone exam is converted from /60.
-- When both are present, their scores are added as a /100 subject result.

create or replace function public.admin_publish_student_term_report(
  target_enrollment_id uuid,
  target_term_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  enrollment_exists boolean;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Administrator access required';
  end if;

  select exists (
    select 1
    from public.student_enrollments se
    join public.terms t on t.id = target_term_id and t.session_id = se.session_id
    where se.id = target_enrollment_id
  ) into enrollment_exists;

  if not enrollment_exists then
    raise exception 'Student enrolment does not belong to the selected term session';
  end if;

  -- Publish the report even when some or all assessment fields are still blank.
  update public.results
  set status = 'published'::public.result_status,
      published_at = now()
  where enrollment_id = target_enrollment_id
    and term_id = target_term_id;

  insert into public.student_term_reports
    (enrollment_id, term_id, status, published_at, updated_by, updated_at)
  values
    (target_enrollment_id, target_term_id, 'published'::public.result_status, now(), auth.uid(), now())
  on conflict (enrollment_id, term_id)
  do update set
    status = 'published'::public.result_status,
    published_at = now(),
    updated_by = auth.uid(),
    updated_at = now();
end;
$$;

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
  subject_results as (
    select e.enrollment_id, rs.subject_id, r.ca_score, r.exam_score,
      case
        when r.ca_score is not null and r.exam_score is not null
          then r.ca_score + r.exam_score
        when r.ca_score is not null then (r.ca_score / 40.0) * 100.0
        when r.exam_score is not null then (r.exam_score / 60.0) * 100.0
        else null
      end as subject_percentage
    from cohort e
    join required_subjects rs on rs.enrollment_id = e.enrollment_id
    left join public.results r on r.enrollment_id = e.enrollment_id
      and r.subject_id = rs.subject_id and r.term_id = target_term_id
  ),
  per_student as (
    select e.enrollment_id,
      count(sr.subject_id)::integer as required_count,
      count(sr.subject_percentage)::integer as assessed_subject_count,
      count(sr.subject_id) filter (
        where sr.ca_score is not null and sr.exam_score is not null
      )::integer as fully_completed_subject_count,
      coalesce(sum(sr.subject_percentage), 0)::numeric as total,
      avg(sr.subject_percentage)::numeric as average
    from cohort e
    left join subject_results sr on sr.enrollment_id = e.enrollment_id
    group by e.enrollment_id
  ),
  ranked_students as (
    select enrollment_id, average,
      rank() over (order by average desc)::bigint as class_position
    from per_student
    where assessed_subject_count > 0
  ),
  own_result as (
    select ps.*, ranked.class_position
    from per_student ps
    join own_enrollment own on own.id = ps.enrollment_id
    left join ranked_students ranked on ranked.enrollment_id = ps.enrollment_id
  )
  select
    case when o.assessed_subject_count > 0 then o.total else null end,
    o.average,
    o.class_position,
    (o.required_count > 0 and o.fully_completed_subject_count = o.required_count),
    o.required_count,
    case when o.average is null then 'Pending'
      when o.average >= 80 then 'Excellent result keep it up'
      when o.average >= 70 then 'A very good result, you can always do better'
      when o.average >= 60 then 'A good result put in more effort for better grades'
      when o.average >= 50 then 'An average performance, put in more effort'
      when o.average >= 40 then 'Fair result, you can do better than this'
      else 'Performance is below average. Needs serious improvement next term.'
    end
  from own_result o;
$$;

revoke all on function public.admin_publish_student_term_report(uuid, uuid) from public, anon;
grant execute on function public.admin_publish_student_term_report(uuid, uuid) to authenticated;
revoke all on function public.student_get_term_performance_summary(uuid) from public, anon;
grant execute on function public.student_get_term_performance_summary(uuid) to authenticated;
