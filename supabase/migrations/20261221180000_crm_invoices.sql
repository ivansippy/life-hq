-- CRM phase 3: invoices, paid invoices become income, retainer billing, chase tasks.
-- Only adds things. Nothing ever emails a client: "sent" just records that Ivan sent it.

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  number text not null,
  client_id uuid not null references public.clients (id) on delete cascade,
  project_id uuid references public.projects (id) on delete set null,
  retainer_id uuid references public.retainers (id) on delete set null,
  amount numeric(10, 2) not null check (amount > 0),
  issued_on date not null default ((now() at time zone 'America/Denver')::date),
  due_date date not null,
  status text not null default 'draft' check (status in ('draft', 'sent', 'paid', 'overdue')),
  sent_on date,
  paid_on date,
  account text not null default 'personal' check (account in ('racing', 'personal')),
  income_id uuid references public.income (id) on delete set null,
  memo text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, number)
);

create index invoices_client on public.invoices (client_id);
create index invoices_status on public.invoices (user_id, status, due_date);

alter table public.invoices enable row level security;
create policy "owner only" on public.invoices
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Chase tasks point at what they chase, so they are never duplicated and close themselves
alter table public.tasks
  add column invoice_id uuid references public.invoices (id) on delete cascade,
  add column deal_id uuid references public.deals (id) on delete cascade;

create index tasks_invoice on public.tasks (invoice_id) where invoice_id is not null;
create index tasks_deal on public.tasks (deal_id) where deal_id is not null;

-- Numbering (WD-0001, WD-0002, ...) and status dates
create or replace function public.invoice_before() returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'America/Denver')::date;
begin
  if tg_op = 'INSERT' and (new.number is null or new.number = '') then
    -- Serialize numbering per user so two inserts never get the same number
    perform pg_advisory_xact_lock(hashtext('invoice_number:' || new.user_id::text));
    select 'WD-' || lpad((coalesce(max(substring(number from '^WD-(\d+)$')::int), 0) + 1)::text, 4, '0')
      into new.number
      from public.invoices where user_id = new.user_id;
  end if;

  if new.status in ('sent', 'overdue') then
    new.sent_on := coalesce(new.sent_on, v_today);
  end if;
  if new.status = 'paid' then
    new.paid_on := coalesce(new.paid_on, v_today);
  else
    new.paid_on := null;
  end if;
  -- A sent invoice past its due date is overdue; moving the due date out makes it sent again
  if new.status = 'sent' and new.due_date < v_today then
    new.status := 'overdue';
  elsif new.status = 'overdue' and new.due_date >= v_today then
    new.status := 'sent';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

create trigger invoice_before before insert or update on public.invoices
  for each row execute function public.invoice_before();

-- Paid creates the income entry (once); un-paying removes it. Payment also closes the chase task.
create or replace function public.invoice_paid() returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_income uuid;
begin
  if new.status = 'paid' and new.income_id is null then
    insert into public.income (user_id, source_type, client_id, amount, received_on, account, memo)
    values (new.user_id, 'client', new.client_id, new.amount, new.paid_on, new.account, 'Invoice ' || new.number)
    returning id into v_income;
    update public.invoices set income_id = v_income where id = new.id;
  elsif new.status <> 'paid' and new.income_id is not null then
    update public.invoices set income_id = null where id = new.id;
    delete from public.income where id = new.income_id;
  elsif new.status = 'paid' and new.income_id is not null
        and tg_op = 'UPDATE' and (new.amount, new.paid_on, new.account) is distinct from (old.amount, old.paid_on, old.account) then
    -- Keep the income entry in step with edits to a paid invoice
    update public.income set amount = new.amount, received_on = new.paid_on, account = new.account
      where id = new.income_id;
  end if;

  if new.status in ('paid', 'draft', 'sent') then
    update public.tasks set done = true where invoice_id = new.id and done = false;
  end if;
  return null;
end;
$$;

create trigger invoice_paid after insert or update of status, amount, paid_on, account on public.invoices
  for each row execute function public.invoice_paid();

-- Moving a deal on (or pushing its close date out) closes its follow up task
create or replace function public.deal_close_task() returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.stage is distinct from old.stage
     or new.expected_close is distinct from old.expected_close then
    update public.tasks set done = true where deal_id = new.id and done = false;
  end if;
  return null;
end;
$$;

create trigger deal_close_task after update of stage, expected_close on public.deals
  for each row execute function public.deal_close_task();

-- The daily job: bill retainers, flag overdue invoices, create chase tasks.
-- Runs from pg_cron as the database owner (no RLS), so every statement names its user explicitly.
create or replace function public.crm_daily() returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'America/Denver')::date;
  r record;
  v_bills int := 0;
  v_overdue int := 0;
  v_tasks int := 0;
  v_n int;
begin
  -- 1. Retainers whose bill date has come: one draft invoice per month owed, then move the date on
  for r in
    select * from public.retainers
    where status = 'active' and next_bill_date is not null and next_bill_date <= v_today
    for update
  loop
    while r.next_bill_date <= v_today loop
      insert into public.invoices (user_id, client_id, retainer_id, amount, issued_on, due_date, memo)
      values (
        r.user_id, r.client_id, r.id, r.monthly_amount, r.next_bill_date, r.next_bill_date + 14,
        coalesce((select name from public.services where id = r.service_id), 'Retainer')
          || ', ' || to_char(r.next_bill_date, 'FMMonth YYYY')
      );
      v_bills := v_bills + 1;
      r.next_bill_date := (r.next_bill_date + interval '1 month')::date;
    end loop;
    update public.retainers set next_bill_date = r.next_bill_date, updated_at = now() where id = r.id;
  end loop;

  -- 2. Sent invoices past due are overdue
  update public.invoices set status = 'overdue'
    where status = 'sent' and due_date < v_today;
  get diagnostics v_overdue = row_count;

  -- 3. A 15 minute chase task for each overdue invoice without an open one
  insert into public.tasks (user_id, title, area, est_minutes, due_date, invoice_id)
  select i.user_id,
         'Chase invoice ' || i.number || ': ' || c.name || ', $' || to_char(i.amount, 'FM999,990.00'),
         'work', 15, v_today, i.id
  from public.invoices i
  join public.clients c on c.id = i.client_id
  where i.status = 'overdue'
    and not exists (select 1 from public.tasks t where t.invoice_id = i.id and t.done = false);
  get diagnostics v_n = row_count;
  v_tasks := v_n;

  -- 4. A 15 minute follow up task for each open deal at or past its expected close date
  insert into public.tasks (user_id, title, area, est_minutes, due_date, deal_id)
  select d.user_id,
         'Follow up deal: ' || coalesce(c.name, l.name, 'deal')
           || coalesce(', ' || s.name, ''),
         'work', 15, v_today, d.id
  from public.deals d
  left join public.clients c on c.id = d.client_id
  left join public.leads l on l.id = d.lead_id
  left join public.services s on s.id = d.service_id
  where d.stage in ('snapshot_sent', 'call', 'proposal')
    and d.expected_close is not null and d.expected_close <= v_today
    and not exists (select 1 from public.tasks t where t.deal_id = d.id and t.done = false);
  get diagnostics v_n = row_count;
  v_tasks := v_tasks + v_n;

  return jsonb_build_object('invoices_created', v_bills, 'marked_overdue', v_overdue, 'tasks_created', v_tasks);
end;
$$;

-- Only the scheduler runs it (it touches every user's rows)
revoke execute on function public.crm_daily() from public, anon, authenticated;

-- 4:20am Denver in winter (5:20 in summer): before the 11:30 UTC morning plan places the new tasks
select cron.schedule('crm-daily', '20 11 * * *', 'select public.crm_daily()');
