-- Map each Senior Secondary subject to one or more departments.
create table if not exists public.subject_departments (
  subject_id uuid not null references public.subjects(id) on delete cascade,
  department text not null check (department in ('science', 'arts', 'commercial')),
  primary key (subject_id, department)
);

alter table public.subject_departments enable row level security;

drop policy if exists "subject_departments_read_authenticated" on public.subject_departments;
create policy "subject_departments_read_authenticated"
on public.subject_departments for select to authenticated
using (true);

drop policy if exists "subject_departments_admin_manage" on public.subject_departments;
create policy "subject_departments_admin_manage"
on public.subject_departments for all to authenticated
using ((select public.is_admin()))
with check ((select public.is_admin()));

grant select, insert, update, delete on public.subject_departments to authenticated;

-- Update a subject's department list as one transaction.
create or replace function public.set_senior_subject_departments(
  target_subject_id uuid,
  target_departments text[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only an administrator can change subject departments.';
  end if;

  if target_departments is null
     or cardinality(target_departments) = 0
     or exists (
       select 1
       from unnest(target_departments) as item(department)
       where item.department not in ('science', 'arts', 'commercial')
     ) then
    raise exception 'Choose at least one valid department.';
  end if;

  if not exists (
    select 1 from public.subjects
    where id = target_subject_id and school_section = 'senior'
  ) then
    raise exception 'The selected subject is not a Senior Secondary subject.';
  end if;

  delete from public.subject_departments
  where subject_id = target_subject_id;

  insert into public.subject_departments (subject_id, department)
  select target_subject_id, distinct_department
  from (
    select distinct unnest(target_departments) as distinct_department
  ) selected_departments;
end;
$$;

revoke all on function public.set_senior_subject_departments(uuid, text[]) from public;
grant execute on function public.set_senior_subject_departments(uuid, text[]) to authenticated;
