-- Run once in SQL Editor (already included in schema.sql for new setups).
-- Storage delete needs a select policy too.
create policy qimg_select on storage.objects for select to authenticated
  using (bucket_id = 'question-images' and public.my_role() in ('admin','coach'));
