-- Safe admin-only reversal of mistaken enrolments.
-- The student's profile/auth account and admission number are never deleted.
-- Any dependent record blocks reversal, including results, report cards and
-- subject selections. The FK scan also protects future tables that reference
-- student_enrollments(id).

create table if not exists public.admin_enrollment_reversals (
  id uuid primary key default gen_random_uuid(),
  enrollment_id uuid not null,
  student_id uuid not null,
  class_id uuid not null,
  session_id uuid not null,
  original_created_at timestamptz not null,
  reversed_by uuid not null,
  reversed_at timestamptz not null default now()
);

revoke all on public.admin_enrollment_reversals from public, anon, authenticated;

create or replace function public.admin_revert_student_enrollment(
  target_enrollment_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  enrollment_row record;
  fk record;
  has_reference boolean;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Administrator access required.';
  end if;

  select se.id, se.student_id, se.class_id, se.session_id, se.created_at
    into enrollment_row
  from public.student_enrollments se
  where se.id = target_enrollment_id
  for update;

  if not found then
    raise exception 'This enrolment no longer exists. Refresh the page.';
  end if;

  -- Check every single-column foreign key that points to student_enrollments.id.
  -- This prevents ON DELETE CASCADE from removing any academic/dependent data.
  for fk in
    select ns.nspname as schema_name,
           rel.relname as table_name,
           att.attname as column_name
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace ns on ns.oid = rel.relnamespace
    join pg_attribute att on att.attrelid = rel.oid and att.attnum = con.conkey[1]
    join pg_attribute ref_att on ref_att.attrelid = con.confrelid and ref_att.attnum = con.confkey[1]
    where con.contype = 'f'
      and con.confrelid = 'public.student_enrollments'::regclass
      and cardinality(con.conkey) = 1
      and cardinality(con.confkey) = 1
      and ref_att.attname = 'id'
  loop
    execute format(
      'select exists (select 1 from %I.%I where %I = $1)',
      fk.schema_name, fk.table_name, fk.column_name
    ) into has_reference using target_enrollment_id;

    if has_reference then
      raise exception 'This enrolment has linked records and cannot be reverted. No data was changed. Use the appropriate correction process instead.';
    end if;
  end loop;

  insert into public.admin_enrollment_reversals (
    enrollment_id, student_id, class_id, session_id,
    original_created_at, reversed_by
  ) values (
    enrollment_row.id, enrollment_row.student_id, enrollment_row.class_id,
    enrollment_row.session_id, enrollment_row.created_at, auth.uid()
  );

  delete from public.student_enrollments
  where id = target_enrollment_id;

  if not found then
    raise exception 'The enrolment could not be reverted.';
  end if;
end;
$$;

revoke all on function public.admin_revert_student_enrollment(uuid) from public, anon;
grant execute on function public.admin_revert_student_enrollment(uuid) to authenticated;
