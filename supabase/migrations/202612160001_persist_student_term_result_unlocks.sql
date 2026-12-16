-- Persist each student's successful result-code unlock separately for each term.
-- The plaintext code is still verified server-side; only the unlock entitlement is stored.
create table if not exists public.student_term_result_unlocks (
  student_id uuid not null references public.profiles(id) on delete cascade,
  term_id uuid not null references public.terms(id) on delete cascade,
  unlocked_at timestamptz not null default now(),
  primary key (student_id, term_id)
);

alter table public.student_term_result_unlocks enable row level security;
revoke all on public.student_term_result_unlocks from public, anon, authenticated;

-- A student must supply the code once for each term. After successful verification,
-- the student-term entitlement persists across page reloads and future sign-ins.
create or replace function public.get_student_unlocked_results(
  target_term_id uuid,
  submitted_code text default null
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
  term_already_unlocked boolean := false;
begin
  if auth.uid() is null
     or public.current_user_role() <> 'student'::public.user_role then
    raise exception 'Student access required';
  end if;

  select exists (
    select 1
    from public.student_term_result_unlocks u
    where u.student_id = auth.uid()
      and u.term_id = target_term_id
  ) into term_already_unlocked;

  if not term_already_unlocked then
    if submitted_code is null or length(trim(submitted_code)) < 1 then
      raise exception 'A result access code is required';
    end if;

    select c.code_hash into stored_hash
    from public.student_term_result_codes c
    where c.student_id = auth.uid()
      and c.term_id = target_term_id;

    if stored_hash is null
       or stored_hash <> extensions.digest(
         convert_to(upper(trim(submitted_code)), 'UTF8'),
         'sha256'
       ) then
      raise exception 'Invalid result access code';
    end if;

    insert into public.student_term_result_unlocks (student_id, term_id)
    values (auth.uid(), target_term_id)
    on conflict (student_id, term_id) do nothing;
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

revoke all on function public.get_student_unlocked_results(uuid, text) from public, anon;
grant execute on function public.get_student_unlocked_results(uuid, text) to authenticated;
