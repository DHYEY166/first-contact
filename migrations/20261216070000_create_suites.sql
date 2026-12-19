-- create suites: saved Multi-URL Docs Suites (2 to 5 docs URLs benchmarked in one session).
-- Same model as runs: owners read, insert and delete their own rows through the Data API, and a report is
-- public by link only. anon and signed-in callers fetch ONE suite by its random id through
-- public.get_suite(); the table itself stays owner-only so nobody can list other people's suites
-- (a listing would expose the run ids, which are the links to the individual run reports).
create table public.suites (
  id          text primary key check (id ~ '^[A-Za-z0-9]{12}$'),
  owner_id    text not null default auth.uid() references auth."user"(id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 120),
  agent_model text check (char_length(agent_model) <= 120),
  -- [{ url, runId, status: "ok" | "error", error }], 2 to 5 entries
  items       jsonb not null check (
                jsonb_typeof(items) = 'array'
                and jsonb_array_length(items) between 2 and 5
                and pg_column_size(items) <= 20000
              ),
  created_at  timestamptz not null default now()
);
create index suites_owner_created_idx on public.suites (owner_id, created_at desc);
alter table public.suites enable row level security;
create policy "own_select" on public.suites for select to authenticated
  using ((select auth.uid()) = owner_id);
create policy "own_insert" on public.suites for insert to authenticated
  with check ((select auth.uid()) = owner_id);
create policy "own_delete" on public.suites for delete to authenticated
  using ((select auth.uid()) = owner_id);
-- Saved suites are immutable: no update grant or policy.
grant select, insert, delete on public.suites to authenticated;
-- The public report: one suite by id, without owner_id. SECURITY DEFINER bypasses RLS for this
-- single-row lookup only; an unknown id returns no rows.
create function public.get_suite(suite_id text)
returns table (id text, name text, agent_model text, items jsonb, created_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select s.id, s.name, s.agent_model, s.items, s.created_at
  from public.suites s
  where s.id = suite_id
$$;
revoke execute on function public.get_suite(text) from public;
grant execute on function public.get_suite(text) to anon, authenticated;
