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

-- Aktive Strategie: pro User genau eine (oder keine). Alles im System baut darauf auf.
create table public.active_strategy (
  user_id       uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  strategy_id   uuid not null references public.strategies(id) on delete cascade,
  activated_at  timestamptz not null default now(),
  account_size  numeric not null default 100000,
  state         jsonb not null default '{}'::jsonb
);
alter table public.active_strategy enable row level security;
create policy "own active: select" on public.active_strategy for select using ((select auth.uid()) = user_id);
create policy "own active: insert" on public.active_strategy for insert with check ((select auth.uid()) = user_id);
create policy "own active: update" on public.active_strategy for update using ((select auth.uid()) = user_id);
create policy "own active: delete" on public.active_strategy for delete using ((select auth.uid()) = user_id);

-- Archiv: jeder frühere Lauf mit Zusammenfassung. Entsteht beim Strategiewechsel.
create table public.strategy_archive (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null default auth.uid() references auth.users(id) on delete cascade,
  strategy_id     uuid not null references public.strategies(id) on delete cascade,
  activated_at    timestamptz not null,
  deactivated_at  timestamptz not null default now(),
  account_size    numeric not null,
  final_state     jsonb not null default '{}'::jsonb,
  summary         jsonb not null default '{}'::jsonb
);
alter table public.strategy_archive enable row level security;
create policy "own archive: select" on public.strategy_archive for select using ((select auth.uid()) = user_id);
create policy "own archive: insert" on public.strategy_archive for insert with check ((select auth.uid()) = user_id);

-- ── Trading-Journal ──────────────────────────────────────
create table public.journal_entries (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  traded_at   timestamptz not null,
  symbol      text not null,
  direction   text not null check (direction in ('long', 'short')),
  lots        numeric not null check (lots > 0),
  entry_price numeric not null,
  stop_price  numeric,
  target_price numeric,
  exit_price  numeric,
  result_r    numeric,
  pnl         numeric,
  screenshot  text,
  notes       text,
  tags        text[] not null default '{}',
  created_at  timestamptz not null default now()
);
alter table public.journal_entries enable row level security;
create policy "own journal: select" on public.journal_entries for select using ((select auth.uid()) = user_id);
create policy "own journal: insert" on public.journal_entries for insert with check ((select auth.uid()) = user_id);
create policy "own journal: update" on public.journal_entries for update using ((select auth.uid()) = user_id);
create policy "own journal: delete" on public.journal_entries for delete using ((select auth.uid()) = user_id);
