-- Securely expose only the signed-in student's published report-card details.
create or replace function public.student_get_published_report_card(target_term_id uuid)
returns table (
  days_school_opened integer,
  days_attended integer,
  psychomotor_scores jsonb,
  affective_scores jsonb,
  teacher_remark text,
  principal_remark text,
  teacher_name text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null
     or public.current_user_role() is distinct from 'student'::public.user_role then
    raise exception 'Student access required';
  end if;

  return query
  select
    report.days_school_opened,
    report.days_attended,
    report.psychomotor_scores,
    report.affective_scores,
    report.teacher_remark,
    report.principal_remark,
    coalesce(teacher.full_name, '')
  from public.student_term_reports report
  join public.student_enrollments enrollment
    on enrollment.id = report.enrollment_id
  left join public.profiles teacher
    on teacher.id = report.teacher_id
  where enrollment.student_id = auth.uid()
    and report.term_id = target_term_id
    and report.status = 'published'::public.result_status;
end;
$$;

revoke all on function public.student_get_published_report_card(uuid) from public, anon;
grant execute on function public.student_get_published_report_card(uuid) to authenticated;
