-- Active catalog items can be previewed before merchant verification.
-- Inventory remains private unless the product is verified and has stock.
drop policy if exists "public can read verified active products" on public.fabric_products;
create policy "public can read active catalog previews" on public.fabric_products
  for select using (active = true);
