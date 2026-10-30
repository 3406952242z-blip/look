-- Storage bucket `deliverables` was created by hand in the dashboard and never
-- written down, so any other environment came up without it. The code comments
-- in features/storage/workspace-assets.ts already treat it as a real public
-- bucket; this makes that true for everyone instead of only for the machine the
-- bucket happened to be clicked into existence on.
--
-- Idempotent: running it on the existing project only re-asserts `public = true`.

insert into storage.buckets (id, name, public, file_size_limit)
values ('deliverables', 'deliverables', true, 52428800)
on conflict (id) do update set public = true;