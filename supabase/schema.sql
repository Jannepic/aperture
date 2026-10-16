-- Aperture – Datenbank-Schema (Supabase / Postgres). Im Supabase SQL Editor ausführen.
-- Jede Zeile gehört einem User; Row Level Security erlaubt nur Zugriff auf eigene Daten.

create table public.strategies (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name        text not null,
  source_text text,
  spec        jsonb not null,
  created_at  timestamptz not null default now()
);
alter table public.strategies enable row level security;
create policy "own strategies: select" on public.strategies for select using ((select auth.uid()) = user_id);
create policy "own strategies: insert" on public.strategies for insert with check ((select auth.uid()) = user_id);
create policy "own strategies: update" on public.strategies for update using ((select auth.uid()) = user_id);
create policy "own strategies: delete" on public.strategies for delete using ((select auth.uid()) = user_id);

create table public.backtest_runs (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  strategy_id  uuid not null references public.strategies(id) on delete cascade,
  settings     jsonb not null,
  summary      jsonb not null,
  result       jsonb not null,
  created_at   timestamptz not null default now()
);
alter table public.backtest_runs enable row level security;
create policy "own runs: select" on public.backtest_runs for select using ((select auth.uid()) = user_id);
create policy "own runs: insert" on public.backtest_runs for insert with check ((select auth.uid()) = user_id);
create policy "own runs: delete" on public.backtest_runs for delete using ((select auth.uid()) = user_id);
