-- Private inspiration storage. Files are owned by the customer folder and are
-- never exposed through a public URL.
insert into storage.buckets (id, name, public)
values ('tailoring-references', 'tailoring-references', false)
on conflict (id) do update set public = false;

drop policy if exists "customers and staff can read tailoring references" on storage.objects;
create policy "customers and staff can read tailoring references"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'tailoring-references'
    and ((storage.foldername(name))[1] = (select auth.uid()::text)
      or (select public.current_user_role()) in ('merchant', 'admin', 'tailor'))
  );

drop policy if exists "customers can upload tailoring references" on storage.objects;
create policy "customers can upload tailoring references"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'tailoring-references'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );

drop policy if exists "customers can update tailoring references" on storage.objects;
create policy "customers can update tailoring references"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'tailoring-references'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  )
  with check (
    bucket_id = 'tailoring-references'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );

drop policy if exists "customers can delete tailoring references" on storage.objects;
create policy "customers can delete tailoring references"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'tailoring-references'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );
