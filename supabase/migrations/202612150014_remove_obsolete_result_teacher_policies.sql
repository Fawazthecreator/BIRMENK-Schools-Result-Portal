-- Remove obsolete teacher result policies that do not enforce the current-term restriction.
-- The replacement class-teacher policies remain in place and enforce current-term draft writes.

drop policy if exists results_teacher_insert_draft on public.results;
drop policy if exists results_teacher_update_draft_or_admin on public.results;
