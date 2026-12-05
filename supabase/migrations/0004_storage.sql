-- Storage: two private buckets.
--   library           safety manual, SDS, policies. Everyone signed in reads; library admins write.
--   submission-media  form photos and files, stored as <employee id>/<attachment id>. The uploader can
--                     write their own folder; readers are whoever can see the record it belongs to.

insert into storage.buckets (id, name, public)
values ('library', 'library', false), ('submission-media', 'submission-media', false)
on conflict (id) do nothing;

create policy library_objects_read on storage.objects for select to authenticated
  using (bucket_id = 'library' and public.current_employee_id() is not null);
create policy library_objects_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'library' and public.has_tile('library_admin'));
create policy library_objects_update on storage.objects for update to authenticated
  using (bucket_id = 'library' and public.has_tile('library_admin'));
create policy library_objects_delete on storage.objects for delete to authenticated
  using (bucket_id = 'library' and public.has_tile('library_admin'));

create policy media_objects_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'submission-media' and (storage.foldername(name))[1] = public.current_employee_id());
-- upsert on retry: only while the file is still the uploader's and not yet part of a record
create policy media_objects_update on storage.objects for update to authenticated
  using (
    bucket_id = 'submission-media'
    and (storage.foldername(name))[1] = public.current_employee_id()
    and not exists (select 1 from public.submission_media m where m.object_path = objects.name and m.submission_id is not null)
  );
create policy media_objects_read on storage.objects for select to authenticated
  using (
    bucket_id = 'submission-media'
    and (
      (storage.foldername(name))[1] = public.current_employee_id()
      or exists (select 1 from public.submission_media m where m.object_path = objects.name) -- media_read RLS applies; qualify: m has a name column too
    )
  );
