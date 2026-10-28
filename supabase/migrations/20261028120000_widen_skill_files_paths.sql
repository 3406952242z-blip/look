-- Widen skill_files paths beyond scripts/ | references/ | assets/.
--
-- Why: real skills keep their payload under arbitrary directory names
-- (canvas-design/canvas-fonts/, theme collections, templates/, data/…). The
-- original check silently rejected those rows — the import endpoint logs
-- "skill import file insert failed (non-fatal)" and the skill lands with zero
-- files, which looks like a broken import.
--
-- Safe replacement keeps the security property (relative path, no traversal,
-- no absolute paths) without prescribing directory names.
--
-- Apply with: supabase db push  (or psql -f this file)
-- After applying, change ALLOWED dirs back to "collect everything" in
-- apps/server/src/features/skills/skill-import-service.ts (see the comment in
-- Step 3; the file already carries the caps: 80 files / 512KB each / 8MB total).

alter table public.skill_files
  drop constraint if exists skill_files_file_path_check;

alter table public.skill_files
  add constraint skill_files_file_path_check
  check (
    length(file_path) between 1 and 500
    and file_path not like '/%'
    and file_path !~ '(^|/)\.\.(/|$)'
    and file_path !~ '\\'
  );

comment on constraint skill_files_file_path_check on public.skill_files is
  'Relative path without traversal; directory names are not restricted (see migration 20261028120000).';