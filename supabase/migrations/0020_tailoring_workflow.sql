-- Complete the persistent tailoring workflow without creating demo records.
alter table public.tailors add column if not exists bio_ar text;
alter table public.tailors add column if not exists specialties text[] not null default '{}'::text[];
alter table public.tailors add column if not exists portfolio_urls jsonb not null default '[]'::jsonb;
alter table public.tailors add column if not exists availability jsonb not null default '{}'::jsonb;
alter table public.tailors add column if not exists rating numeric(3,2) check (rating is null or (rating >= 0 and rating <= 5));
alter table public.tailors add column if not exists review_count integer not null default 0 check (review_count >= 0);

alter table public.tailoring_requests add column if not exists measurement_profile_id uuid references public.measurement_profiles(id) on delete set null;
alter table public.tailoring_requests add column if not exists appointment_at timestamptz;
alter table public.tailoring_requests add column if not exists appointment_note text;
alter table public.tailoring_requests add column if not exists quote_status text not null default 'pending' check (quote_status in ('pending', 'accepted', 'rejected'));
alter table public.tailoring_requests add column if not exists fabric_cost_egp numeric(12,2) check (fabric_cost_egp is null or fabric_cost_egp >= 0);
alter table public.tailoring_requests add column if not exists additional_services_egp numeric(12,2) not null default 0 check (additional_services_egp >= 0);
alter table public.tailoring_requests add column if not exists delivery_fee_egp numeric(12,2) not null default 0 check (delivery_fee_egp >= 0);
alter table public.tailoring_requests add column if not exists quote_total_egp numeric(12,2) check (quote_total_egp is null or quote_total_egp >= 0);
alter table public.tailoring_requests add column if not exists quote_notes text;
alter table public.tailoring_requests add column if not exists quoted_at timestamptz;
alter table public.tailoring_requests add column if not exists customer_response_at timestamptz;
alter table public.tailoring_requests add column if not exists estimated_completion_date date;

create index if not exists tailoring_requests_quote_status_idx
  on public.tailoring_requests(quote_status, updated_at desc);
create index if not exists tailoring_requests_appointment_idx
  on public.tailoring_requests(appointment_at)
  where appointment_at is not null;

drop policy if exists "users can respond to own tailoring quote" on public.tailoring_requests;
create policy "users can respond to own tailoring quote" on public.tailoring_requests
  for update using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create or replace function public.respond_to_tailoring_quote(
  p_request_id uuid,
  p_response text
)
returns table (id uuid, quote_status text, status text, customer_response_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  request_row public.tailoring_requests%rowtype;
begin
  if auth.uid() is null then
    raise exception 'authentication_required';
  end if;
  if p_response not in ('accepted', 'rejected') then
    raise exception 'invalid_quote_response';
  end if;

  select * into request_row
  from public.tailoring_requests
  where id = p_request_id and user_id = auth.uid()
  for update;

  if not found then
    raise exception 'request_not_found';
  end if;
  if request_row.quote_status <> 'pending' or request_row.quote_total_egp is null then
    raise exception 'quote_not_available';
  end if;

  update public.tailoring_requests
  set quote_status = p_response,
      status = case when p_response = 'accepted' then 'accepted' else 'cancelled' end,
      customer_response_at = now(),
      updated_at = now()
  where id = p_request_id;

  insert into public.notifications (user_id, title, body)
  values (
    request_row.user_id,
    case when p_response = 'accepted' then 'تم قبول عرض التفصيل' else 'تم رفض عرض التفصيل' end,
    case when p_response = 'accepted' then 'تم قبول العرض. سيتواصل معك فريق صَالِح لتأكيد الخطوة التالية.' else 'تم رفض العرض الحالي. يمكنك التواصل مع الفريق إذا رغبتِ في تعديل التفاصيل.' end
  );

  return query
  select tr.id, tr.quote_status, tr.status, tr.customer_response_at
  from public.tailoring_requests tr
  where tr.id = p_request_id;
end;
$$;

revoke all on function public.respond_to_tailoring_quote(uuid, text) from public;
grant execute on function public.respond_to_tailoring_quote(uuid, text) to authenticated;
