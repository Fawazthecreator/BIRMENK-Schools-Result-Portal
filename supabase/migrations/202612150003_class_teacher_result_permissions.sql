-- BIRMENK: class teachers enter all subject scores for their assigned class.
-- A teacher assignment with subject_id IS NULL designates the class teacher.

drop policy if exists results_teacher_insert_draft on public.results;
create policy results_class_teacher_insert_draft on public.results
for insert to authenticated
with check (
  status = 'draft'
  and entered_by = (select auth.uid())
  and exists (
    select 1 from public.student_enrollments se
    join public.teacher_assignments ta on ta.class_id = se.class_id
    where se.id = results.enrollment_id
      and ta.teacher_id = (select auth.uid())
      and ta.subject_id is null
  )
);

drop policy if exists results_teacher_update_draft_or_admin on public.results;
create policy results_class_teacher_update_draft_or_admin on public.results
for update to authenticated
using (
  (select public.is_admin())
  or (
    status = 'draft'
    and exists (
      select 1 from public.student_enrollments se
      join public.teacher_assignments ta on ta.class_id = se.class_id
      where se.id = results.enrollment_id
        and ta.teacher_id = (select auth.uid())
        and ta.subject_id is null
    )
  )
)
with check (
  (select public.is_admin())
  or (
    status = 'draft'
    and exists (
      select 1 from public.student_enrollments se
      join public.teacher_assignments ta on ta.class_id = se.class_id
      where se.id = results.enrollment_id
        and ta.teacher_id = (select auth.uid())
        and ta.subject_id is null
    )
  )
);
