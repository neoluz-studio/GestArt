-- 0023: cuotas y cobranzas, disponibles para cualquier empresa como módulo

-- Módulo nuevo, desactivado por defecto en todas las empresas (cada una lo activa en Configuración > Navegación)
insert into modules (code, default_label, default_icon, is_core)
values ('installments', 'Cuotas y cobranzas', 'cash', false)
on conflict (code) do nothing;

insert into company_modules (company_id, module_id, enabled, sort_order)
select c.id, m.id, false, 0
from companies c
cross join modules m
where m.code = 'installments'
on conflict (company_id, module_id) do nothing;

-- Planes de cuota: una compra financiada por un cliente
create table if not exists installment_plans (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  client_id uuid not null references clients(id) on delete restrict,
  order_id uuid references orders(id) on delete set null,
  location_id uuid references locations(id) on delete set null,
  product_description text not null,
  total_amount numeric(14,2) not null check (total_amount > 0),
  installment_count int not null check (installment_count between 1 and 60),
  first_due_date date not null,
  status text not null default 'active' check (status in ('active', 'completed', 'cancelled')),
  notes text,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists installment_plans_company_idx on installment_plans(company_id);
create index if not exists installment_plans_client_idx on installment_plans(client_id);

-- Cada cuota del plan
create table if not exists installments (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  plan_id uuid not null references installment_plans(id) on delete cascade,
  number int not null check (number >= 1),
  due_date date not null,
  amount numeric(14,2) not null check (amount > 0),
  paid_amount numeric(14,2) not null default 0 check (paid_amount >= 0),
  status text not null default 'pending' check (status in ('pending', 'paid', 'cancelled')),
  payment_method text check (payment_method in ('cash', 'transfer')),
  paid_at timestamptz,
  receipt_path text,
  cash_movement_id uuid references cash_movements(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (plan_id, number)
);

create index if not exists installments_company_idx on installments(company_id);
create index if not exists installments_due_idx on installments(company_id, due_date, status);

alter table installment_plans enable row level security;
alter table installments enable row level security;

drop policy if exists "plans_miembros" on installment_plans;
create policy "plans_miembros" on installment_plans
for all to authenticated
using (
  exists (
    select 1 from company_memberships m
    where m.user_id = auth.uid() and m.status = 'active'
      and m.company_id = installment_plans.company_id
  )
)
with check (
  exists (
    select 1 from company_memberships m
    where m.user_id = auth.uid() and m.status = 'active'
      and m.company_id = installment_plans.company_id
  )
);

drop policy if exists "installments_miembros" on installments;
create policy "installments_miembros" on installments
for all to authenticated
using (
  exists (
    select 1 from company_memberships m
    where m.user_id = auth.uid() and m.status = 'active'
      and m.company_id = installments.company_id
  )
)
with check (
  exists (
    select 1 from company_memberships m
    where m.user_id = auth.uid() and m.status = 'active'
      and m.company_id = installments.company_id
  )
);

-- Bucket privado para comprobantes de transferencia (separado del bucket de DNI)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('comprobantes-pago', 'comprobantes-pago', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = false,
      file_size_limit = 5242880,
      allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

drop policy if exists "comprobantes_select_miembros" on storage.objects;
drop policy if exists "comprobantes_insert_miembros" on storage.objects;
drop policy if exists "comprobantes_update_miembros" on storage.objects;
drop policy if exists "comprobantes_delete_miembros" on storage.objects;

create policy "comprobantes_select_miembros" on storage.objects
for select to authenticated
using (
  bucket_id = 'comprobantes-pago'
  and exists (
    select 1 from company_memberships m
    where m.user_id = auth.uid() and m.status = 'active'
      and m.company_id::text = (storage.foldername(name))[1]
  )
);

create policy "comprobantes_insert_miembros" on storage.objects
for insert to authenticated
with check (
  bucket_id = 'comprobantes-pago'
  and exists (
    select 1 from company_memberships m
    where m.user_id = auth.uid() and m.status = 'active'
      and m.company_id::text = (storage.foldername(name))[1]
  )
);

create policy "comprobantes_update_miembros" on storage.objects
for update to authenticated
using (
  bucket_id = 'comprobantes-pago'
  and exists (
    select 1 from company_memberships m
    where m.user_id = auth.uid() and m.status = 'active'
      and m.company_id::text = (storage.foldername(name))[1]
  )
);

create policy "comprobantes_delete_miembros" on storage.objects
for delete to authenticated
using (
  bucket_id = 'comprobantes-pago'
  and exists (
    select 1 from company_memberships m
    where m.user_id = auth.uid() and m.status = 'active'
      and m.company_id::text = (storage.foldername(name))[1]
  )
);