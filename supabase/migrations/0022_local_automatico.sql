-- 0022: si una operación nueva llega sin local, se asigna el primer local activo de la empresa

create or replace function set_default_location()
returns trigger
language plpgsql
as $$
begin
  if new.location_id is null then
    select l.id into new.location_id
    from locations l
    where l.company_id = new.company_id
      and l.is_active
    order by l.created_at
    limit 1;
  end if;
  return new;
end;
$$;

drop trigger if exists orders_default_location on orders;
create trigger orders_default_location
before insert on orders
for each row execute function set_default_location();

drop trigger if exists sales_default_location on sales;
create trigger sales_default_location
before insert on sales
for each row execute function set_default_location();

drop trigger if exists cash_movements_default_location on cash_movements;
create trigger cash_movements_default_location
before insert on cash_movements
for each row execute function set_default_location();

drop trigger if exists payments_default_location on payments;
create trigger payments_default_location
before insert on payments
for each row execute function set_default_location();