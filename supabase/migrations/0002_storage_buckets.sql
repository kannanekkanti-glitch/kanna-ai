-- KANNA Storage Bucket & RLS Policies (0002_storage_buckets.sql)
-- Private bucket for user attachments (images, PDFs, voice memos)

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'kanna-attachments',
  'kanna-attachments',
  false,
  15728640,
  array[
    'image/jpeg',
    'image/png',
    'image/webp',
    'application/pdf',
    'text/plain',
    'audio/m4a',
    'audio/mp4',
    'audio/mpeg',
    'audio/wav'
  ]
)
on conflict (id) do nothing;

-- Users can only read/write/update/delete files under their own `<user_id>/...` folder.
-- Note: upsert requires INSERT + SELECT + UPDATE.
create policy "kanna_attachments_select_own"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'kanna-attachments'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "kanna_attachments_insert_own"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'kanna-attachments'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "kanna_attachments_update_own"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'kanna-attachments'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'kanna-attachments'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "kanna_attachments_delete_own"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'kanna-attachments'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
