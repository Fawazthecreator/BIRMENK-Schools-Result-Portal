-- Store per-student attendance totals on each term report card.
alter table public.student_term_reports
  add column if not exists days_school_opened integer,
  add column if not exists days_attended integer;

alter table public.student_term_reports
  drop constraint if exists student_term_reports_attendance_valid;

alter table public.student_term_reports
  add constraint student_term_reports_attendance_valid
  check (
    (days_school_opened is null or days_school_opened >= 0)
    and (days_attended is null or days_attended >= 0)
    and (
      days_school_opened is null
      or days_attended is null
      or days_attended <= days_school_opened
    )
  );
