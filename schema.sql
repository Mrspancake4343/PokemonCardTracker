-- Paste into Supabase: SQL Editor -> New query -> Run
create table if not exists public.cards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  card_id text not null,
  qty int not null default 1 check (qty > 0),
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (user_id, card_id)
);

alter table public.cards enable row level security;
grant select, insert, update, delete on public.cards to authenticated;

create policy "own cards select" on public.cards for select using (auth.uid() = user_id);
create policy "own cards insert" on public.cards for insert with check (auth.uid() = user_id);
create policy "own cards update" on public.cards for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own cards delete" on public.cards for delete using (auth.uid() = user_id);
