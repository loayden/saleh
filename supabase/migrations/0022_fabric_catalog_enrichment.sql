alter table public.fabric_products
  add column if not exists name_en text,
  add column if not exists gallery_urls text[] not null default '{}',
  add column if not exists garment_inspirations jsonb not null default '[]'::jsonb,
  add column if not exists color_variants jsonb not null default '[]'::jsonb,
  add column if not exists ai_review jsonb not null default '{}'::jsonb;

alter table public.fabric_products
  add constraint fabric_products_gallery_urls_limit
  check (cardinality(gallery_urls) <= 20) not valid;

alter table public.fabric_products
  add constraint fabric_products_garment_inspirations_array
  check (jsonb_typeof(garment_inspirations) = 'array') not valid;

alter table public.fabric_products
  add constraint fabric_products_color_variants_array
  check (jsonb_typeof(color_variants) = 'array') not valid;

alter table public.fabric_products
  add constraint fabric_products_ai_review_object
  check (jsonb_typeof(ai_review) = 'object') not valid;

create or replace function public.create_order_with_reservation(
  p_city text,
  p_district text,
  p_address_line text,
  p_phone text,
  p_lines jsonb
) returns uuid language plpgsql security invoker set search_path = public as $$
declare
  v_user uuid := auth.uid();
  v_order uuid;
  v_line jsonb;
  v_product public.fabric_products;
  v_meters numeric(12,2);
  v_color text;
  v_variant_stock numeric(12,2);
  v_variants jsonb;
  v_subtotal numeric(12,2) := 0;
  v_delivery numeric(12,2) := case when p_city = 'الإسكندرية' then 60 else 50 end;
begin
  if v_user is null then raise exception 'AUTH_REQUIRED'; end if;
  if p_city not in ('القاهرة', 'الإسكندرية') then raise exception 'CITY_NOT_SUPPORTED'; end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 or jsonb_array_length(p_lines) > 50 then raise exception 'LINES_REQUIRED'; end if;
  insert into public.orders (user_id, city, district, address_line, phone, subtotal_egp, delivery_fee_egp)
    values (v_user, p_city, p_district, p_address_line, p_phone, 0, v_delivery) returning id into v_order;
  for v_line in select * from jsonb_array_elements(p_lines) loop
    select fp.* into v_product from public.fabric_products fp join public.inventory i on i.product_id = fp.id where fp.id = (v_line->>'product_id')::uuid and fp.active = true and fp.verified = true for update of fp;
    v_meters := (v_line->>'meters')::numeric;
    v_color := nullif(trim(v_line->>'color'), '');
    if v_meters is null or v_meters <= 0 then raise exception 'INVALID_QUANTITY'; end if;
    if not found then raise exception 'PRODUCT_NOT_AVAILABLE'; end if;
    if jsonb_array_length(coalesce(v_product.color_variants, '[]'::jsonb)) > 0 then
      select nullif(variant->>'meters', '')::numeric into v_variant_stock
      from jsonb_array_elements(v_product.color_variants) variant
      where lower(trim(variant->>'name_ar')) = lower(coalesce(v_color, '')) limit 1;
      if not found then raise exception 'COLOR_NOT_AVAILABLE'; end if;
      if coalesce(v_variant_stock, 0) < v_meters then raise exception 'INSUFFICIENT_COLOR_STOCK'; end if;
      select jsonb_agg(
        case when lower(trim(variant->>'name_ar')) = lower(v_color)
          then jsonb_set(variant, '{meters}', to_jsonb((variant->>'meters')::numeric - v_meters), true)
          else variant end order by ordinal
      ) into v_variants
      from jsonb_array_elements(v_product.color_variants) with ordinality as colors(variant, ordinal);
      update public.fabric_products set color_variants = v_variants where id = v_product.id;
    end if;
    update public.inventory set meters = meters - v_meters, updated_at = now() where product_id = v_product.id and meters >= v_meters;
    if not found then raise exception 'INSUFFICIENT_STOCK'; end if;
    insert into public.order_items (order_id, product_id, meters, unit_price_egp, color) values (v_order, v_product.id, v_meters, v_product.price_egp, v_color);
    insert into public.inventory_movements (product_id, order_id, delta_meters, reason) values (v_product.id, v_order, -v_meters, 'order_reservation');
    v_subtotal := v_subtotal + (v_product.price_egp * v_meters);
  end loop;
  update public.orders set subtotal_egp = v_subtotal where id = v_order;
  insert into public.payments (order_id) values (v_order);
  insert into public.deliveries (order_id, status) values (v_order, 'new');
  return v_order;
end;
$$;

create or replace function public.set_fabric_color_stock(p_product_id uuid, p_color text, p_meters numeric)
returns numeric language plpgsql security invoker set search_path = public as $$
declare
  v_variants jsonb;
  v_total numeric(12,2);
  v_found boolean := false;
begin
  if p_meters is null or p_meters < 0 or p_meters > 100000 or nullif(trim(p_color), '') is null then raise exception 'INVALID_COLOR_STOCK'; end if;
  select color_variants into v_variants from public.fabric_products where id = p_product_id for update;
  if not found then raise exception 'PRODUCT_NOT_FOUND'; end if;
  select exists(select 1 from jsonb_array_elements(v_variants) variant where lower(trim(variant->>'name_ar')) = lower(trim(p_color))) into v_found;
  if not v_found then raise exception 'COLOR_NOT_FOUND'; end if;
  select jsonb_agg(
    case when lower(trim(variant->>'name_ar')) = lower(trim(p_color))
      then jsonb_set(variant, '{meters}', to_jsonb(p_meters), true)
      else variant end order by ordinal
  ) into v_variants
  from jsonb_array_elements(v_variants) with ordinality as colors(variant, ordinal);
  select coalesce(sum((variant->>'meters')::numeric), 0) into v_total from jsonb_array_elements(v_variants) variant;
  update public.fabric_products set color_variants = v_variants where id = p_product_id;
  update public.inventory set meters = v_total, updated_at = now() where product_id = p_product_id;
  return v_total;
end;
$$;

revoke all on function public.set_fabric_color_stock(uuid, text, numeric) from public;
grant execute on function public.set_fabric_color_stock(uuid, text, numeric) to authenticated;
