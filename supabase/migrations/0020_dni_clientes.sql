-- 0020: fotos de DNI de clientes (bucket privado + columnas)

-- Columnas en clients
alter table clients
  add column if not exists dni_number text,
  add column if not exists dni_front_path text,
  add column if not exists dni_back_path text;

-- Bucket privado
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('dni-clientes', 'dni-clientes', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = false,
      file_size_limit = 5242880,
      allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

-- Reglas de acceso: solo miembros activos de la empresa dueña de la carpeta
drop policy if exists "dni_select_miembros" on storage.objects;
drop policy if exists "dni_insert_miembros" on storage.objects;
drop policy if exists "dni_update_miembros" on storage.objects;
drop policy if exists "dni_delete_miembros" on storage.objects;

create policy "dni_select_miembros" on storage.objects
for select to authenticated
using (
  bucket_id = 'dni-clientes'
  and exists (
    select 1 from company_memberships m
    where m.user_id = auth.uid()
      and m.status = 'active'
      and m.company_id::text = (storage.foldername(name))[1]
  )
);

create policy "dni_insert_miembros" on storage.objects
for insert to authenticated
with check (
  bucket_id = 'dni-clientes'
  and exists (
    select 1 from company_memberships m
    where m.user_id = auth.uid()
      and m.status = 'active'
      and m.company_id::text = (storage.foldername(name))[1]
  )
);

create policy "dni_update_miembros" on storage.objects
for update to authenticated
using (
  bucket_id = 'dni-clientes'
  and exists (
    select 1 from company_memberships m
    where m.user_id = auth.uid()
      and m.status = 'active'
      and m.company_id::text = (storage.foldername(name))[1]
  )
);

create policy "dni_delete_miembros" on storage.objects
for delete to authenticated
using (
  bucket_id = 'dni-clientes'
  and exists (
    select 1 from company_memberships m
    where m.user_id = auth.uid()
      and m.status = 'active'
      and m.company_id::text = (storage.foldername(name))[1]
  )
);