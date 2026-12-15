-- Fix PL/pgSQL ambiguity between the output parameter student_id and
-- the student_term_result_codes table column in the ON CONFLICT target.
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

    insert into public.student_term_result_codes as stored_codes
      (student_id, term_id, code_hash, generated_by, generated_at)
    values
      (
        enrolled_student.id,
        target_term_id,
        extensions.digest(convert_to(new_code, 'UTF8'), 'sha256'),
        auth.uid(),
        now()
      )
    on conflict on constraint student_term_result_codes_student_id_term_id_key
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

revoke all on function public.admin_generate_term_result_codes(uuid) from public, anon;
grant execute on function public.admin_generate_term_result_codes(uuid) to authenticated;
