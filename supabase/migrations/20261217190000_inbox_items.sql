-- Important emails posted by the "Life HQ inbox sweep" scheduled Claude task,
-- shown on the Today screen by InboxCard.
create table public.inbox_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  gmail_thread_id text not null,
  from_name text,
  from_email text,
  subject text,
  received_at timestamptz,
  summary text,
  why text,
  priority text default 'normal' check (priority in ('high', 'normal')),
  category text check (category in ('client', 'sponsor', 'racing', 'personal', 'other')),
  draft_body text,
  draft_url text,
  thread_url text,
  needs_decision boolean not null default false,
  status text not null default 'open' check (status in ('open', 'done', 'dismissed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, gmail_thread_id)
);

alter table public.inbox_items enable row level security;

create policy "owner only" on public.inbox_items
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
