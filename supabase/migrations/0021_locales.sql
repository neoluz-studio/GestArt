-- 0021: locales dentro de una misma empresa (centro, barrio, etc.)

create table if not exists locations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  name text not null,
  address text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists locations_company_idx on locations(company_id);

alter table locations enable row level security;

drop policy if exists "locations_select_miembros" on locations;
drop policy if exists "locations_insert_miembros" on locations;
drop policy if exists "locations_update_miembros" on locations;
drop policy if exists "locations_delete_miembros" on locations;

create policy "locations_select_miembros" on locations
for select to authenticated
using (
  exists (
    select 1 from company_memberships m
    where m.user_id = auth.uid()
      and m.status = 'active'
      and m.company_id = locations.company_id
  )
);

create policy "locations_insert_miembros" on locations
for insert to authenticated
with check (
  exists (
    select 1 from company_memberships m
    where m.user_id = auth.uid()
      and m.status = 'active'
      and m.company_id = locations.company_id
  )
);

create policy "locations_update_miembros" on locations
for update to authenticated
using (
  exists (
    select 1 from company_memberships m
    where m.user_id = auth.uid()
      and m.status = 'active'
      and m.company_id = locations.company_id
  )
);

create policy "locations_delete_miembros" on locations
for delete to authenticated
using (
  exists (
    select 1 from company_memberships m
    where m.user_id = auth.uid()
      and m.status = 'active'
      and m.company_id = locations.company_id
  )
);

-- Columna location_id en las tablas que registran operaciones.
-- Es nullable para que el código actual siga funcionando mientras lo adaptamos.
alter table orders add column if not exists location_id uuid references locations(id) on delete set null;
alter table sales add column if not exists location_id uuid references locations(id) on delete set null;
alter table cash_movements add column if not exists location_id uuid references locations(id) on delete set null;
alter table payments add column if not exists location_id uuid references locations(id) on delete set null;

create index if not exists orders_location_idx on orders(location_id);
create index if not exists sales_location_idx on sales(location_id);
create index if not exists cash_movements_location_idx on cash_movements(location_id);
create index if not exists payments_location_idx on payments(location_id);

-- Un local inicial por cada empresa que no tenga ninguno.
insert into locations (company_id, name)
select c.id, 'Local principal'
from companies c
where not exists (select 1 from locations l where l.company_id = c.id);

-- Asignar los registros existentes al local principal de su empresa.
update orders o set location_id = l.id
from locations l
where l.company_id = o.company_id and o.location_id is null
  and l.name = 'Local principal';

update sales s set location_id = l.id
from locations l
where l.company_id = s.company_id and s.location_id is null
  and l.name = 'Local principal';

update cash_movements cm set location_id = l.id
from locations l
where l.company_id = cm.company_id and cm.location_id is null
  and l.name = 'Local principal';

update payments p set location_id = l.id
from locations l
where l.company_id = p.company_id and p.location_id is null
  and l.name = 'Local principal';