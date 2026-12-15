-- Teacher report-card fields and assigned-class access.
alter table public.student_term_reports
  add column if not exists psychomotor_scores jsonb not null default '{}'::jsonb,
  add column if not exists affective_scores jsonb not null default '{}'::jsonb,
  add column if not exists teacher_remark text not null default '',
  add column if not exists teacher_id uuid references public.profiles(id) on delete set null;

drop policy if exists student_term_reports_teacher_draft on public.student_term_reports;
create policy student_term_reports_teacher_draft
on public.student_term_reports
for all to authenticated
using (
  status = 'draft'::public.result_status
  and exists (
    select 1
    from public.student_enrollments se
    where se.id = student_term_reports.enrollment_id
      and (select public.is_assigned_teacher(se.class_id, null))
  )
)
with check (
  status = 'draft'::public.result_status
  and exists (
    select 1
    from public.student_enrollments se
    where se.id = student_term_reports.enrollment_id
      and (select public.is_assigned_teacher(se.class_id, null))
  )
);

grant select, insert, update on public.student_term_reports to authenticated;
