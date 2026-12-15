-- Admin report-card management: per-student, per-term principal remarks and publishing.
create table if not exists public.student_term_reports (
  id uuid primary key default gen_random_uuid(),
  enrollment_id uuid not null references public.student_enrollments(id) on delete cascade,
  term_id uuid not null references public.terms(id) on delete cascade,
  principal_remark text not null default '',
  status public.result_status not null default 'draft',
  published_at timestamptz,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (enrollment_id, term_id)
);

alter table public.student_term_reports enable row level security;
drop policy if exists student_term_reports_admin_all on public.student_term_reports;
create policy student_term_reports_admin_all
on public.student_term_reports
for all to authenticated
using ((select public.is_admin()))
with check ((select public.is_admin()));

-- Admins must be able to add a missing subject-result row when correcting a report.
drop policy if exists results_admin_insert on public.results;
create policy results_admin_insert
on public.results
for insert to authenticated
with check ((select public.is_admin()));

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
  enrollment_row record;
  expected_subject_count integer;
  completed_subject_count integer;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Administrator access required';
  end if;

  select se.id, se.session_id, c.school_section
    into enrollment_row
  from public.student_enrollments se
  join public.classes c on c.id = se.class_id
  join public.terms t on t.id = target_term_id and t.session_id = se.session_id
  where se.id = target_enrollment_id;

  if not found then
    raise exception 'Student enrolment does not belong to the selected term session';
  end if;

  if enrollment_row.school_section = 'senior' then
    select count(*) into expected_subject_count
    from public.enrollment_subjects es
    where es.enrollment_id = target_enrollment_id;
  else
    select count(*) into expected_subject_count
    from public.subjects s
    where s.school_section = enrollment_row.school_section;
  end if;

  if expected_subject_count = 0 then
    raise exception 'No subjects are assigned to this student report';
  end if;

  select count(*) into completed_subject_count
  from public.results r
  join public.subjects s on s.id = r.subject_id
  where r.enrollment_id = target_enrollment_id
    and r.term_id = target_term_id
    and r.ca_score is not null
    and r.exam_score is not null
    and (
      (enrollment_row.school_section = 'senior' and exists (
        select 1 from public.enrollment_subjects es
        where es.enrollment_id = target_enrollment_id and es.subject_id = r.subject_id
      ))
      or
      (enrollment_row.school_section <> 'senior' and s.school_section = enrollment_row.school_section)
    );

  if completed_subject_count <> expected_subject_count then
    raise exception 'This report is not complete. Enter CA and exam scores for every subject before publishing.';
  end if;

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

revoke all on function public.admin_publish_student_term_report(uuid, uuid) from public, anon;
grant execute on function public.admin_publish_student_term_report(uuid, uuid) to authenticated;
