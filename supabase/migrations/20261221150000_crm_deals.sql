-- CRM phase 2: a services catalog, a deals pipeline, and retainers.
-- Only adds things. Existing rows are untouched.

-- What Waterfall Digital sells
create table public.services (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null check (length(name) between 1 and 200),
  kind text not null check (kind in ('one_time', 'recurring', 'hourly')),
  price numeric(10, 2) not null check (price >= 0),
  price_is_from boolean not null default false,  -- "$1,500+" style prices
  -- The retainer to offer once a project for this service is done
  follow_on_service_id uuid,
  active boolean not null default true,
  sort int not null default 0,
  created_at timestamptz not null default now(),
  constraint services_follow_on_fkey foreign key (follow_on_service_id) references public.services (id) on delete set null
);

create unique index services_name on public.services (user_id, lower(name));

alter table public.services enable row level security;
create policy "owner only" on public.services
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Seed the catalog for the account (one user; signups are off)
insert into public.services (user_id, name, kind, price, price_is_from, sort)
select u.id, s.name, s.kind, s.price, s.from_price, s.sort
from auth.users u
cross join (values
  ('Website Build',           'one_time',  1500, true,  10),
  ('Refresh',                 'one_time',   500, true,  20),
  ('Care Plan',               'recurring',  100, false, 30),
  ('AI Visibility Audit',     'one_time',   450, false, 40),
  ('AI Monitoring',           'recurring',  150, false, 50),
  ('GBP Setup',               'one_time',   200, false, 60),
  ('Automations setup',       'one_time',   400, false, 70),
  ('Automations maintenance', 'recurring',   75, false, 80),
  ('Graphic Design',          'one_time',   150, true,  90),
  ('IT Support',              'hourly',      65, false, 100)
) as s(name, kind, price, from_price, sort)
on conflict do nothing;

-- Which retainer follows which project
update public.services s set follow_on_service_id = f.id
from public.services f
where f.user_id = s.user_id
  and (s.name, f.name) in (
    ('Website Build', 'Care Plan'),
    ('Refresh', 'Care Plan'),
    ('AI Visibility Audit', 'AI Monitoring'),
    ('Automations setup', 'Automations maintenance')
  );

-- Projects can say what service they are, so finishing one can offer the follow on retainer
alter table public.projects
  add column service_id uuid references public.services (id) on delete set null;

-- Deals: a possible sale to a client or a lead.
-- A deal starts on a lead or a client; converting the lead fills in client_id and keeps lead_id as history.
create table public.deals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  client_id uuid references public.clients (id) on delete cascade,
  lead_id uuid references public.leads (id) on delete cascade,
  service_id uuid references public.services (id) on delete set null,
  project_id uuid references public.projects (id) on delete set null,
  value numeric(10, 2) not null default 0 check (value >= 0),
  stage text not null default 'snapshot_sent'
    check (stage in ('snapshot_sent', 'call', 'proposal', 'won', 'lost')),
  expected_close date,
  closed_on date,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (num_nonnulls(client_id, lead_id) >= 1)
);

create index deals_client on public.deals (client_id) where client_id is not null;
create index deals_lead on public.deals (lead_id) where lead_id is not null;
create index deals_stage on public.deals (user_id, stage);

alter table public.deals enable row level security;
create policy "owner only" on public.deals
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Stamp the close date (Denver day) when a deal is won or lost, clear it if reopened
create or replace function public.deal_stage_dates() returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.stage in ('won', 'lost') then
    if tg_op = 'INSERT' or old.stage not in ('won', 'lost') then
      new.closed_on := coalesce(new.closed_on, (now() at time zone 'America/Denver')::date);
    end if;
  else
    new.closed_on := null;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger deal_stage_dates before insert or update on public.deals
  for each row execute function public.deal_stage_dates();

-- Retainers: monthly recurring work for a client
create table public.retainers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  client_id uuid not null references public.clients (id) on delete cascade,
  service_id uuid references public.services (id) on delete set null,
  monthly_amount numeric(10, 2) not null check (monthly_amount > 0),
  start_date date not null,
  status text not null default 'active' check (status in ('active', 'paused', 'cancelled')),
  next_bill_date date,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index retainers_client on public.retainers (client_id);

alter table public.retainers enable row level security;
create policy "owner only" on public.retainers
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Converting a lead now also moves its deals onto the new client
create or replace function public.convert_lead_to_client(
  p_lead_id uuid,
  p_name text default null,
  p_contact_name text default null,
  p_email text default null,
  p_phone text default null,
  p_industry text default null,
  p_status text default 'active'
) returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_lead public.leads;
  v_client_id uuid;
  v_name text;
begin
  select * into v_lead from public.leads where id = p_lead_id;
  if not found then
    raise exception 'Lead not found';
  end if;
  if v_lead.track <> 'client' then
    raise exception 'Only client leads can become clients';
  end if;

  select id into v_client_id from public.clients where source_lead_id = p_lead_id;

  v_name := coalesce(nullif(trim(p_name), ''), v_lead.name);
  if v_client_id is null then
    select id into v_client_id from public.clients
      where lower(name) = lower(v_name) and source_lead_id is null
      limit 1;
    if v_client_id is not null then
      update public.clients set
        source_lead_id = p_lead_id,
        contact_name = coalesce(contact_name, nullif(trim(p_contact_name), ''), v_lead.contact_name),
        email = coalesce(email, nullif(trim(p_email), ''), v_lead.contact_email),
        phone = coalesce(phone, nullif(trim(p_phone), '')),
        industry = coalesce(industry, nullif(trim(p_industry), '')),
        updated_at = now()
      where id = v_client_id;
    end if;
  end if;

  if v_client_id is null then
    insert into public.clients (name, status, contact_name, email, phone, industry, source_lead_id, notes)
    values (
      v_name,
      coalesce(p_status, 'active'),
      coalesce(nullif(trim(p_contact_name), ''), v_lead.contact_name),
      coalesce(nullif(trim(p_email), ''), v_lead.contact_email),
      nullif(trim(p_phone), ''),
      nullif(trim(p_industry), ''),
      p_lead_id,
      v_lead.why
    )
    returning id into v_client_id;

    insert into public.interactions (client_id, type, summary)
    values (v_client_id, 'note', 'Converted from outreach lead');
  end if;

  update public.deals set client_id = v_client_id
    where lead_id = p_lead_id and client_id is null;

  update public.leads
    set status = 'won', follow_up_on = null, updated_at = now()
    where id = p_lead_id and status <> 'won';

  return v_client_id;
end;
$$;
