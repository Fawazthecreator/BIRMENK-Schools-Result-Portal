-- Lock teacher edits to the single globally current academic term.
-- Keep one current term globally, preferring the current academic session.
with chosen_current_term as (
  select t.id
  from public.terms t
  left join public.academic_sessions s on s.id = t.session_id
  where t.is_current = true
  order by coalesce(s.is_current, false) desc, t.starts_on desc nulls last, t.name desc
  limit 1
)
update public.terms t
set is_current = (t.id = (select id from chosen_current_term))
where t.is_current = true;

-- A single global current term prevents parallel "current" terms in different sessions.
create unique index if not exists one_current_term_global
  on public.terms ((is_current))
  where is_current = true;

create or replace function public.keep_one_current_term()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.is_current = true then
    update public.terms
    set is_current = false
    where is_current = true
      and id <> new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists terms_keep_one_current_term on public.terms;
create trigger terms_keep_one_current_term
before insert or update of is_current on public.terms
for each row execute procedure public.keep_one_current_term();

-- Teachers may continue reading assigned-class reports from previous terms.
drop policy if exists student_term_reports_teacher_draft on public.student_term_reports;
drop policy if exists student_term_reports_teacher_read_assigned on public.student_term_reports;
drop policy if exists student_term_reports_teacher_insert_current_draft on public.student_term_reports;
drop policy if exists student_term_reports_teacher_update_current_draft on public.student_term_reports;

create policy student_term_reports_teacher_read_assigned
on public.student_term_reports
for select to authenticated
using (
  exists (
    select 1
    from public.student_enrollments se
    where se.id = student_term_reports.enrollment_id
      and (select public.is_assigned_teacher(se.class_id, null))
  )
);

create policy student_term_reports_teacher_insert_current_draft
on public.student_term_reports
for insert to authenticated
with check (
  status = 'draft'::public.result_status
  and exists (
    select 1
    from public.student_enrollments se
    where se.id = student_term_reports.enrollment_id
      and (select public.is_assigned_teacher(se.class_id, null))
  )
  and exists (
    select 1 from public.terms t
    where t.id = student_term_reports.term_id and t.is_current = true
  )
);

create policy student_term_reports_teacher_update_current_draft
on public.student_term_reports
for update to authenticated
using (
  status = 'draft'::public.result_status
  and exists (
    select 1
    from public.student_enrollments se
    where se.id = student_term_reports.enrollment_id
      and (select public.is_assigned_teacher(se.class_id, null))
  )
  and exists (
    select 1 from public.terms t
    where t.id = student_term_reports.term_id and t.is_current = true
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
  and exists (
    select 1 from public.terms t
    where t.id = public.student_term_reports.term_id and t.is_current = true
  )
);

-- Result scores remain readable for prior terms, but teacher writes are current-term only.
drop policy if exists results_class_teacher_insert_draft on public.results;
create policy results_class_teacher_insert_draft
on public.results
for insert to authenticated
with check (
  status = 'draft'::public.result_status
  and entered_by = (select auth.uid())
  and exists (
    select 1
    from public.student_enrollments se
    join public.teacher_assignments ta on ta.class_id = se.class_id
    where se.id = results.enrollment_id
      and ta.teacher_id = (select auth.uid())
      and ta.subject_id is null
  )
  and exists (
    select 1 from public.terms t
    where t.id = results.term_id and t.is_current = true
  )
);

drop policy if exists results_class_teacher_update_draft_or_admin on public.results;
create policy results_class_teacher_update_draft_or_admin
on public.results
for update to authenticated
using (
  (select public.is_admin())
  or (
    status = 'draft'::public.result_status
    and exists (
      select 1
      from public.student_enrollments se
      join public.teacher_assignments ta on ta.class_id = se.class_id
      where se.id = results.enrollment_id
        and ta.teacher_id = (select auth.uid())
        and ta.subject_id is null
    )
    and exists (
      select 1 from public.terms t
      where t.id = results.term_id and t.is_current = true
    )
  )
)
with check (
  (select public.is_admin())
  or (
    status = 'draft'::public.result_status
    and exists (
      select 1
      from public.student_enrollments se
      join public.teacher_assignments ta on ta.class_id = se.class_id
      where se.id = results.enrollment_id
        and ta.teacher_id = (select auth.uid())
        and ta.subject_id is null
    )
    and exists (
      select 1 from public.terms t
      where t.id = results.term_id and t.is_current = true
    )
  )
);
