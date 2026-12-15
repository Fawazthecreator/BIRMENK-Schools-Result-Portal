-- BIRMENK Schools Results Portal: initial schema
-- Apply this migration in the Supabase SQL Editor.
create extension if not exists pgcrypto;

create type public.user_role as enum ('admin', 'teacher', 'student');
create type public.result_status as enum ('draft', 'published');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  email text,
  role public.user_role not null default 'student',
  admission_number text unique,
  staff_number text unique,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.academic_sessions (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  starts_on date,
  ends_on date,
  is_current boolean not null default false,
  created_at timestamptz not null default now(),
  check (ends_on is null or starts_on is null or ends_on >= starts_on)
);
create unique index one_current_academic_session on public.academic_sessions (is_current) where is_current;

create table public.terms (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.academic_sessions(id) on delete cascade,
  name text not null,
  starts_on date,
  ends_on date,
  is_current boolean not null default false,
  unique (session_id, name),
  check (ends_on is null or starts_on is null or ends_on >= starts_on)
);
create unique index one_current_term_per_session on public.terms (session_id) where is_current;

create table public.classes (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  level_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table public.subjects (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  code text unique,
  created_at timestamptz not null default now()
);

create table public.class_subjects (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete cascade,
  unique (class_id, subject_id)
);

create table public.teacher_assignments (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  class_id uuid not null references public.classes(id) on delete cascade,
  subject_id uuid references public.subjects(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (teacher_id, class_id, subject_id)
);

create table public.student_enrollments (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  class_id uuid not null references public.classes(id) on delete restrict,
  session_id uuid not null references public.academic_sessions(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (student_id, session_id)
);

create table public.results (
  id uuid primary key default gen_random_uuid(),
  enrollment_id uuid not null references public.student_enrollments(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete restrict,
  term_id uuid not null references public.terms(id) on delete cascade,
  ca_score numeric(5,2) not null default 0 check (ca_score between 0 and 40),
  exam_score numeric(5,2) not null default 0 check (exam_score between 0 and 60),
  total_score numeric(5,2) generated always as (ca_score + exam_score) stored,
  teacher_comment text,
  status public.result_status not null default 'draft',
  entered_by uuid references public.profiles(id) on delete set null,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (enrollment_id, subject_id, term_id)
);

create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null,
  audience public.user_role[] not null default array['admin','teacher','student']::public.user_role[],
  is_published boolean not null default false,
  published_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

-- New auth users are always students initially. Only the trusted admin
-- provisioning Edge Function should change a profile's role.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, email, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    new.email,
    'student'::public.user_role
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

create or replace function public.current_user_role()
returns public.user_role
language sql stable security definer set search_path = ''
as $$
  select role from public.profiles
  where id = (select auth.uid()) and is_active = true
$$;

create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(public.current_user_role() = 'admin'::public.user_role, false)
$$;

create or replace function public.is_assigned_teacher(target_class uuid, target_subject uuid default null)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.teacher_assignments ta
    where ta.teacher_id = (select auth.uid())
      and ta.class_id = target_class
      and (target_subject is null or ta.subject_id is null or ta.subject_id = target_subject)
  )
$$;

alter table public.profiles enable row level security;
alter table public.academic_sessions enable row level security;
alter table public.terms enable row level security;
alter table public.classes enable row level security;
alter table public.subjects enable row level security;
alter table public.class_subjects enable row level security;
alter table public.teacher_assignments enable row level security;
alter table public.student_enrollments enable row level security;
alter table public.results enable row level security;
alter table public.announcements enable row level security;

-- Profiles: users can read their own profile; admins can read all profiles.
create policy "profiles_select_self_or_admin" on public.profiles
for select to authenticated
using (id = (select auth.uid()) or (select public.is_admin()));

-- School reference data is visible to signed-in users; only admins manage it.
create policy "sessions_read_authenticated" on public.academic_sessions
for select to authenticated using (true);
create policy "sessions_admin_manage" on public.academic_sessions
for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

create policy "terms_read_authenticated" on public.terms
for select to authenticated using (true);
create policy "terms_admin_manage" on public.terms
for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

create policy "classes_read_authenticated" on public.classes
for select to authenticated using (true);
create policy "classes_admin_manage" on public.classes
for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

create policy "subjects_read_authenticated" on public.subjects
for select to authenticated using (true);
create policy "subjects_admin_manage" on public.subjects
for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

create policy "class_subjects_read_authenticated" on public.class_subjects
for select to authenticated using (true);
create policy "class_subjects_admin_manage" on public.class_subjects
for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

create policy "teacher_assignments_read_self_or_admin" on public.teacher_assignments
for select to authenticated using (teacher_id = (select auth.uid()) or (select public.is_admin()));
create policy "teacher_assignments_admin_manage" on public.teacher_assignments
for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

create policy "enrollments_read_student_teacher_admin" on public.student_enrollments
for select to authenticated
using (
  student_id = (select auth.uid())
  or (select public.is_admin())
  or (select public.is_assigned_teacher(class_id, null))
);
create policy "enrollments_admin_manage" on public.student_enrollments
for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

create policy "results_read_published_or_staff" on public.results
for select to authenticated
using (
  (status = 'published' and exists (
    select 1 from public.student_enrollments se
    where se.id = enrollment_id and se.student_id = (select auth.uid())
  ))
  or (select public.is_admin())
  or exists (
    select 1 from public.results r
    join public.student_enrollments se on se.id = r.enrollment_id
    where r.id = results.id and (select public.is_assigned_teacher(se.class_id, r.subject_id))
  )
);
create policy "results_teacher_insert_draft" on public.results
for insert to authenticated
with check (
  status = 'draft'
  and entered_by = (select auth.uid())
  and exists (
    select 1 from public.student_enrollments se
    where se.id = enrollment_id
      and (select public.is_assigned_teacher(se.class_id, subject_id))
  )
);
create policy "results_teacher_update_draft_or_admin" on public.results
for update to authenticated
using (
  (select public.is_admin())
  or (
    status = 'draft'
    and exists (
      select 1 from public.student_enrollments se
      where se.id = enrollment_id
        and (select public.is_assigned_teacher(se.class_id, subject_id))
    )
  )
)
with check (
  (select public.is_admin())
  or (
    status = 'draft'
    and exists (
      select 1 from public.student_enrollments se
      where se.id = enrollment_id
        and (select public.is_assigned_teacher(se.class_id, subject_id))
    )
  )
);

create policy "announcements_read_published_audience_or_admin" on public.announcements
for select to authenticated
using (
  (select public.is_admin())
  or (
    is_published = true
    and (select public.current_user_role()) = any(audience)
  )
);
create policy "announcements_admin_manage" on public.announcements
for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

-- Keep updated_at current on result edits.
create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
create trigger results_set_updated_at
before update on public.results
for each row execute procedure public.set_updated_at();

-- Grant authenticated clients access to the tables; RLS controls each row.
grant usage on schema public to authenticated;
grant select, insert, update, delete on
  public.academic_sessions, public.terms, public.classes, public.subjects,
  public.class_subjects, public.teacher_assignments, public.student_enrollments,
  public.results, public.announcements to authenticated;
grant select on public.profiles to authenticated;
