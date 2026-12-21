-- CRM phase 1: richer clients, an activity timeline, and lead to client conversion.
-- Only adds things; the one existing column change (status values) touches no rows.

-- Clients: contact details, where they came from, notes
alter table public.clients
  add column contact_name text,
  add column phone text,
  add column industry text,
  add column source_lead_id uuid references public.leads (id) on delete set null,
  add column notes text,
  add column updated_at timestamptz not null default now();

create unique index clients_source_lead on public.clients (source_lead_id) where source_lead_id is not null;

-- Status: 'lead' becomes 'prospect' (no rows use 'lead' today)
alter table public.clients drop constraint clients_status_check;
update public.clients set status = 'prospect' where status = 'lead';
alter table public.clients
  add constraint clients_status_check check (status in ('prospect', 'active', 'past'));

-- Deleting a client keeps its projects (they lose the link instead of being deleted)
alter table public.projects alter column client_id drop not null;
alter table public.projects drop constraint projects_client_id_fkey;
alter table public.projects
  add constraint projects_client_id_fkey foreign key (client_id) references public.clients (id) on delete set null;

-- Activity timeline: each entry belongs to exactly one client or one lead
create table public.interactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  client_id uuid references public.clients (id) on delete cascade,
  lead_id uuid references public.leads (id) on delete cascade,
  type text not null check (type in ('email', 'call', 'meeting', 'note')),
  date date not null default current_date,
  summary text not null check (length(summary) between 1 and 4000),
  created_at timestamptz not null default now(),
  check (num_nonnulls(client_id, lead_id) = 1)
);

create index interactions_client on public.interactions (client_id, date desc) where client_id is not null;
create index interactions_lead on public.interactions (lead_id, date desc) where lead_id is not null;

alter table public.interactions enable row level security;

create policy "owner only" on public.interactions
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Convert a won client lead into a client, all in one step.
-- Runs as the caller (security invoker), so RLS limits it to their own rows.
-- Safe to call twice: a lead that was already converted returns its client.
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

  -- Already converted
  select id into v_client_id from public.clients where source_lead_id = p_lead_id;

  -- Same name as an existing client without a lead: link that one instead of duplicating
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

  update public.leads
    set status = 'won', follow_up_on = null, updated_at = now()
    where id = p_lead_id and status <> 'won';

  return v_client_id;
end;
$$;

revoke execute on function public.convert_lead_to_client(uuid, text, text, text, text, text, text) from public, anon;
grant execute on function public.convert_lead_to_client(uuid, text, text, text, text, text, text) to authenticated;
