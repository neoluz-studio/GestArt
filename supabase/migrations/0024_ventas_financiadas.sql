-- 0024: ventas financiadas (la caja solo recibe lo cobrado al momento)

alter table sales
  add column if not exists financed boolean not null default false,
  add column if not exists down_payment numeric(14,2) not null default 0;

alter table installment_plans
  add column if not exists sale_id uuid references sales(id) on delete set null;

create index if not exists installment_plans_sale_idx on installment_plans(sale_id);

-- Quitamos la firma anterior para que no haya dos versiones compitiendo
drop function if exists public.create_sale(uuid, jsonb, uuid, text, numeric, uuid, text);

create or replace function public.create_sale(
  p_company_id uuid,
  p_items jsonb,
  p_payment_method_id uuid,
  p_cart_discount_type text default 'percent',
  p_cart_discount_value numeric default 0,
  p_client_id uuid default null,
  p_notes text default null,
  p_financed boolean default false,
  p_down_payment numeric default 0
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sale_id uuid;
  v_number bigint;
  v_item jsonb;
  v_prod public.products%rowtype;
  v_cp public.products%rowtype;
  v_comp record;
  v_qty numeric;
  v_need numeric;
  v_portions numeric;
  v_pending numeric;
  v_bottles numeric;
  v_unit_cost numeric(14,4);
  v_dtype text;
  v_dval numeric;
  v_line numeric(14,2);
  v_disc numeric(14,2);
  v_subtotal numeric(14,2) := 0;
  v_item_disc numeric(14,2) := 0;
  v_cost numeric(14,2) := 0;
  v_after_items numeric(14,2);
  v_cart_disc numeric(14,2) := 0;
  v_total numeric(14,2);
  v_new_stock numeric;
  v_cash numeric(14,2);
begin
  if not public.has_company_permission(p_company_id,'sales.write') then
    raise exception 'No tenés permiso para registrar ventas';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'La venta no tiene productos';
  end if;
  if not exists (
    select 1 from public.payment_methods pm
    where pm.id = p_payment_method_id and pm.company_id = p_company_id and pm.enabled
  ) then
    raise exception 'Método de pago inválido';
  end if;
  if p_client_id is not null and not exists (
    select 1 from public.clients c where c.id = p_client_id and c.company_id = p_company_id
  ) then
    raise exception 'Cliente inválido';
  end if;

  insert into public.company_counters(company_id,next_order_number,next_sale_number)
  values (p_company_id,1,2)
  on conflict (company_id) do update
    set next_sale_number = public.company_counters.next_sale_number + 1,
        updated_at = now()
  returning next_sale_number - 1 into v_number;

  insert into public.sales(company_id,sale_number,payment_method_id,client_id,notes,created_by)
  values (p_company_id,v_number,p_payment_method_id,p_client_id,nullif(trim(coalesce(p_notes,'')),''),auth.uid())
  returning id into v_sale_id;

  update public.sales
    set financed = coalesce(p_financed,false),
        down_payment = case when coalesce(p_financed,false) then greatest(coalesce(p_down_payment,0),0) else 0 end
  where id = v_sale_id;

  for v_item in select * from jsonb_array_elements(p_items) loop
    select * into v_prod from public.products
    where id = (v_item->>'product_id')::uuid
      and company_id = p_company_id
      and is_active
    for update;
    if not found then raise exception 'Producto inexistente o archivado'; end if;

    v_qty := (v_item->>'quantity')::numeric;
    if v_qty is null or v_qty <= 0 then raise exception 'Cantidad inválida en %', v_prod.name; end if;
    if not v_prod.is_for_sale then
      raise exception '% es un insumo y no se vende directamente', v_prod.name;
    end if;

    v_unit_cost := v_prod.cost;

    if v_prod.is_composite then
      v_unit_cost := 0;
      for v_comp in
        select pc.component_id, pc.quantity, pc.measure
        from public.product_components pc
        where pc.product_id = v_prod.id and pc.company_id = p_company_id
        order by pc.component_id
      loop
        select * into v_cp from public.products
        where id = v_comp.component_id and company_id = p_company_id for update;
        if not found then raise exception 'Falta un componente de %', v_prod.name; end if;

        if v_comp.measure = 'portion' and v_cp.portions_per_unit is not null then
          -- Descuento por porciones: la botella se descuenta al consumir la última porción
          v_unit_cost := v_unit_cost + (v_cp.cost / v_cp.portions_per_unit) * v_comp.quantity;
          v_portions := round(v_comp.quantity * v_qty, 3);
          v_pending := v_cp.portions_used + v_portions;

          if v_cp.track_stock and v_pending > v_cp.stock * v_cp.portions_per_unit then
            raise exception 'Stock insuficiente de % para preparar % (quedan % porciones, necesita %)',
              v_cp.name, v_prod.name,
              round(v_cp.stock * v_cp.portions_per_unit - v_cp.portions_used, 2), v_portions;
          end if;

          v_bottles := floor(v_pending / v_cp.portions_per_unit);
          update public.products
          set portions_used = v_pending - v_bottles * v_cp.portions_per_unit,
              stock = case when track_stock then stock - v_bottles else stock end
          where id = v_cp.id;

          insert into public.sale_portion_usage(company_id,sale_id,product_id,portions,bottles_deducted)
          values (p_company_id, v_sale_id, v_cp.id, v_portions, v_bottles);

          if v_cp.track_stock and v_bottles > 0 then
            insert into public.product_stock_movements(
              company_id,product_id,movement_type,quantity,balance_after,reason,sale_id,created_by
            ) values (
              p_company_id,v_cp.id,'out',-v_bottles,v_cp.stock - v_bottles,
              'Venta #'||v_number||' · '||v_prod.name||' (envase terminado)',v_sale_id,auth.uid()
            );
          end if;
        else
          -- Descuento directo en la unidad del componente
          v_unit_cost := v_unit_cost + (v_cp.cost * v_comp.quantity);
          v_need := round(v_comp.quantity * v_qty, 3);

          if v_cp.track_stock then
            if v_cp.stock < v_need then
              raise exception 'Stock insuficiente de % para preparar % (disponible: %, necesita: %)',
                v_cp.name, v_prod.name, v_cp.stock, v_need;
            end if;
            v_new_stock := v_cp.stock - v_need;
            update public.products set stock = v_new_stock where id = v_cp.id;
            insert into public.product_stock_movements(
              company_id,product_id,movement_type,quantity,balance_after,reason,sale_id,created_by
            ) values (
              p_company_id,v_cp.id,'sale',-v_need,v_new_stock,
              'Venta #'||v_number||' · '||v_prod.name,v_sale_id,auth.uid()
            );
          end if;
        end if;
      end loop;
    elsif v_prod.track_stock then
      if v_prod.stock < v_qty then
        raise exception 'Stock insuficiente de % (disponible: %)', v_prod.name, v_prod.stock;
      end if;
      v_new_stock := v_prod.stock - v_qty;
      update public.products set stock = v_new_stock where id = v_prod.id;
      insert into public.product_stock_movements(
        company_id,product_id,movement_type,quantity,balance_after,reason,sale_id,created_by
      ) values (
        p_company_id,v_prod.id,'sale',-v_qty,v_new_stock,'Venta #'||v_number,v_sale_id,auth.uid()
      );
    end if;

    v_dtype := coalesce(nullif(v_item->>'discount_type',''),'percent');
    if v_dtype not in ('percent','amount') then v_dtype := 'percent'; end if;
    v_dval := greatest(coalesce((v_item->>'discount_value')::numeric,0),0);

    v_line := round(v_prod.sale_price * v_qty, 2);
    v_disc := case when v_dtype = 'percent'
                   then round(v_line * least(v_dval,100) / 100, 2)
                   else least(v_dval, v_line) end;

    insert into public.sale_items(
      company_id,sale_id,product_id,name,unit_price,unit_cost,quantity,
      discount_type,discount_value,discount,subtotal,total
    ) values (
      p_company_id,v_sale_id,v_prod.id,v_prod.name,v_prod.sale_price,round(v_unit_cost,2),v_qty,
      v_dtype,v_dval,v_disc,v_line,v_line - v_disc
    );

    v_subtotal  := v_subtotal  + v_line;
    v_item_disc := v_item_disc + v_disc;
    v_cost      := v_cost      + round(v_unit_cost * v_qty, 2);
  end loop;

  v_after_items := v_subtotal - v_item_disc;
  if p_cart_discount_type = 'amount' then
    v_cart_disc := least(greatest(coalesce(p_cart_discount_value,0),0), v_after_items);
  else
    v_cart_disc := round(v_after_items * least(greatest(coalesce(p_cart_discount_value,0),0),100) / 100, 2);
  end if;
  v_total := v_after_items - v_cart_disc;

  update public.sales set
    subtotal = v_subtotal,
    item_discount = v_item_disc,
    cart_discount = v_cart_disc,
    discount_total = v_item_disc + v_cart_disc,
    total = v_total,
    cost_total = v_cost,
    profit = v_total - v_cost
  where id = v_sale_id;

  v_cash := case when coalesce(p_financed,false)
                 then least(greatest(coalesce(p_down_payment,0),0), v_total)
                 else v_total end;

  if v_cash > 0 then
    insert into public.cash_movements(
      company_id,movement_type,category,concept,amount,payment_method_id,
      client_id,reference,occurred_at,source,sale_id,created_by
    ) values (
      p_company_id,'income','sale','Venta #'||v_number,v_cash,p_payment_method_id,
      p_client_id,'VTA-'||v_number,now(),'sale',v_sale_id,auth.uid()
    );
  end if;

  insert into public.activity_logs(company_id,user_id,action,entity_type,entity_id,description,metadata)
  values (p_company_id, auth.uid(), 'sale.created', 'sale', v_sale_id::text,
          'Venta #'||v_number||' registrada',
          jsonb_build_object('total',v_total,'items',jsonb_array_length(p_items)));

  return v_sale_id;
end;
$$;