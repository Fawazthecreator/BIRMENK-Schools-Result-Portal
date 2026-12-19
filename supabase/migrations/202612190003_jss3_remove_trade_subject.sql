-- JSS 3 does not offer Trade Subject. Remove only this class mapping;
-- keep the subject record and any historical result records intact.
delete from public.class_subjects cs
using public.classes c, public.subjects s
where cs.class_id = c.id
  and cs.subject_id = s.id
  and c.name = 'JSS 3'
  and s.school_section = c.school_section
  and lower(trim(s.name)) = 'trade subject';
