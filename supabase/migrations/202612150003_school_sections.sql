-- Organise the school's master class and subject lists by school section.
alter table public.classes
  add column if not exists school_section text not null default 'primary'
  check (school_section in ('primary', 'junior', 'senior'));

alter table public.subjects
  add column if not exists school_section text not null default 'primary'
  check (school_section in ('primary', 'junior', 'senior'));

-- Correct existing class records where their names clearly identify the section.
update public.classes
set school_section = case
  when upper(name) like 'SS%' or upper(name) like 'S.S%' then 'senior'
  when upper(name) like 'JSS%' or upper(name) like 'J.S.S%' then 'junior'
  else school_section
end;

-- A subject such as Mathematics may exist in more than one school section.
alter table public.subjects
  drop constraint if exists subjects_name_key;

create unique index if not exists subjects_name_section_key
  on public.subjects (lower(name), school_section);
