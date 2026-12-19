-- Two bank accounts, racing and personal.
-- A balance is never stored as a running total. Ivan sets a checkpoint ("racing is
-- $2,340 right now"), and the current balance is that checkpoint plus income minus
-- expenses logged for the account after it (by created_at). Every adjustment is kept.
create table public.account_balances (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  account text not null check (account in ('racing', 'personal')),
  balance numeric(12, 2) not null,
  note text,
  created_at timestamptz not null default now()
);

create index account_balances_latest on public.account_balances (user_id, account, created_at desc);

alter table public.account_balances enable row level security;

create policy "owner only" on public.account_balances
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()))
;

-- Which account money came into or went out of. Null on older rows, which don't
-- affect balances (only entries logged after a checkpoint count).
alter table public.income
  add column account text check (account in ('racing', 'personal'));
alter table public.expenses
  add column account text check (account in ('racing', 'personal'));
