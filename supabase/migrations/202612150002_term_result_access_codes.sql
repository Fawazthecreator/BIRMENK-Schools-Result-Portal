-- BIRMENK: term result access codes
-- Students may read CA scores without a code. Exam and cumulative scores
-- are returned only by the server-side function after a valid term code.

create table public.student_term_result_codes (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  term_id uuid not null references public.terms(id) on delete cascade,
  code_hash bytea not null,
  generated_by uuid not null references public.profiles(id),
  generated_at timestamptz not null default now(),
  unique (student_id, term_id)
);

alter table public.student_term_result_codes enable row level security;
revoke all on public.student_term_result_codes from anon, authenticated;

-- Remove student access to the full results row. Staff access remains governed
-- by the existing admin/assigned-teacher policies.
drop policy if exists results_read_published_or_staff on public.results;
create policy results_read_staff_only on public.results
for select to authenticated
using (
  (select public.is_admin())
  or exists (
    select 1
    from public.student_enrollments se
    where se.id = results.enrollment_id
      and (select public.is_assigned_teacher(se.class_id, results.subject_id))
  )
);

-- Students can retrieve only their own published CA scores without a code.
create or replace function public.get_student_ca_results(target_term_id uuid)
returns table (
  result_id uuid,
  subject_id uuid,
  subject_name text,
  ca_score numeric,
  result_status public.result_status
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or public.current_user_role() is distinct from 'student'::public.user_role then
    raise exception 'Student access required';
  end if;

  return query
  select r.id, r.subject_id, s.name, r.ca_score, r.status
  from public.results r
  join public.student_enrollments se on se.id = r.enrollment_id
  join public.subjects s on s.id = r.subject_id
  where se.student_id = auth.uid()
    and r.term_id = target_term_id
    and r.status = 'published'::public.result_status
  order by s.name;
end;
$$;

-- Admins generate or regenerate one unique code per enrolled student for a term.
-- Only the plaintext returned by this function can be distributed; only its hash
-- is stored in the database. Regenerating replaces and invalidates the old code.
create or replace function public.admin_generate_term_result_codes(target_term_id uuid)
returns table (
  student_id uuid,
  student_name text,
  admission_number text,
  access_code text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  enrolled_student record;
  new_code text;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Administrator access required';
  end if;

  if not exists (select 1 from public.terms t where t.id = target_term_id) then
    raise exception 'Term not found';
  end if;

  for enrolled_student in
    select distinct p.id, p.full_name, p.admission_number
    from public.student_enrollments se
    join public.terms t on t.session_id = se.session_id
    join public.profiles p on p.id = se.student_id
    where t.id = target_term_id
      and p.is_active = true
    order by p.full_name, p.id
  loop
    new_code := upper(encode(extensions.gen_random_bytes(8), 'hex'));

    insert into public.student_term_result_codes
      (student_id, term_id, code_hash, generated_by, generated_at)
    values
      (
        enrolled_student.id,
        target_term_id,
        extensions.digest(convert_to(new_code, 'UTF8'), 'sha256'),
        auth.uid(),
        now()
      )
    on conflict (student_id, term_id)
    do update set
      code_hash = excluded.code_hash,
      generated_by = excluded.generated_by,
      generated_at = excluded.generated_at;

    return query
    select enrolled_student.id,
           enrolled_student.full_name,
           enrolled_student.admission_number,
           new_code;
  end loop;
end;
$$;

-- Students exchange their own term code for published exam and cumulative scores.
create or replace function public.get_student_unlocked_results(
  target_term_id uuid,
  submitted_code text
)
returns table (
  result_id uuid,
  subject_id uuid,
  subject_name text,
  ca_score numeric,
  exam_score numeric,
  total_score numeric,
  teacher_comment text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  stored_hash bytea;
begin
  if auth.uid() is null or public.current_user_role() <> 'student'::public.user_role then
    raise exception 'Student access required';
  end if;

  if submitted_code is null or length(trim(submitted_code)) < 1 then
    raise exception 'A result access code is required';
  end if;

  select c.code_hash into stored_hash
  from public.student_term_result_codes c
  where c.student_id = auth.uid()
    and c.term_id = target_term_id;

  if stored_hash is null
     or stored_hash <> extensions.digest(convert_to(upper(trim(submitted_code)), 'UTF8'), 'sha256') then
    raise exception 'Invalid result access code';
  end if;

  return query
  select r.id, r.subject_id, s.name, r.ca_score, r.exam_score,
         r.total_score, r.teacher_comment
  from public.results r
  join public.student_enrollments se on se.id = r.enrollment_id
  join public.subjects s on s.id = r.subject_id
  where se.student_id = auth.uid()
    and r.term_id = target_term_id
    and r.status = 'published'::public.result_status
  order by s.name;
end;
$$;

revoke all on function public.get_student_ca_results(uuid) from public, anon;
revoke all on function public.admin_generate_term_result_codes(uuid) from public, anon;
revoke all on function public.get_student_unlocked_results(uuid, text) from public, anon;

grant execute on function public.get_student_ca_results(uuid) to authenticated;
grant execute on function public.admin_generate_term_result_codes(uuid) to authenticated;
grant execute on function public.get_student_unlocked_results(uuid, text) to authenticated;
