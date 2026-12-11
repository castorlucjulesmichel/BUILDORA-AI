-- Private object storage for generated customer source files.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'buildora-project-files',
  'buildora-project-files',
  false,
  10485760,
  array['text/plain','text/html','text/css','text/javascript','application/json','application/xml','image/svg+xml','image/png','image/jpeg','image/webp','application/pdf','application/zip']
)
on conflict (id) do update set public=false, file_size_limit=10485760;

-- Object names must start with the authenticated owner's UUID.
-- Only the owner may read their own project files. Upload/delete are server-only.
drop policy if exists "buildora_read_own_project_files" on storage.objects;
create policy "buildora_read_own_project_files"
on storage.objects for select to authenticated
using (
  bucket_id='buildora-project-files'
  and (storage.foldername(name))[1] = auth.uid()::text
);

comment on bucket storage.buckets is 'BUILDORA generated source and project assets are private; Edge Functions write using service role.';
