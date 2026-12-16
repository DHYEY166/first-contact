-- create runs: saved First Contact runs.
-- Owners read and insert their own rows through the Data API. A report is public by link only:
-- anon and signed-in callers fetch ONE run by its random id through public.get_run(), and the
-- table itself stays owner-only so nobody can list other people's runs.
create table public.runs (
  id             text primary key check (id ~ '^[A-Za-z0-9]{12}$'),
  owner_id       text not null default auth.uid() references auth."user"(id) on delete cascade,
  docs_url       text not null check (char_length(docs_url) <= 2048),
  questions      jsonb not null check (jsonb_typeof(questions) = 'array' and pg_column_size(questions) <= 100000),
  before_results jsonb not null check (jsonb_typeof(before_results) = 'object' and pg_column_size(before_results) <= 200000),
  after_results  jsonb not null check (jsonb_typeof(after_results) = 'object' and pg_column_size(after_results) <= 200000),
  lesson         text not null check (char_length(lesson) <= 5000),
  overlap        jsonb not null check (jsonb_typeof(overlap) = 'array' and pg_column_size(overlap) <= 100000),
  before_score   int not null check (before_score >= 0),
  after_score    int not null check (after_score >= 0),
  hidden_total   int not null check (hidden_total > 0),
  clean_before   int not null check (clean_before >= 0),
  clean_after    int not null check (clean_after >= 0),
  clean_total    int not null check (clean_total >= 0),
  overlap_count  int not null check (overlap_count >= 0),
  created_at     timestamptz not null default now()
);
create index runs_owner_created_idx on public.runs (owner_id, created_at desc);

alter table public.runs enable row level security;
create policy "own_select" on public.runs for select to authenticated
  using ((select auth.uid()) = owner_id);
create policy "own_insert" on public.runs for insert to authenticated
  with check ((select auth.uid()) = owner_id);
-- Saved runs are immutable: no update or delete grant or policy.
grant select, insert on public.runs to authenticated;

-- The public report: one run by id, without owner_id. SECURITY DEFINER bypasses RLS for this
-- single-row lookup only; an unknown id returns no rows.
create function public.get_run(run_id text)
returns table (
  id text, docs_url text, questions jsonb, before_results jsonb, after_results jsonb,
  lesson text, overlap jsonb, before_score int, after_score int, hidden_total int,
  clean_before int, clean_after int, clean_total int, overlap_count int, created_at timestamptz
)
language sql stable security definer set search_path = ''
as $$
  select r.id, r.docs_url, r.questions, r.before_results, r.after_results,
         r.lesson, r.overlap, r.before_score, r.after_score, r.hidden_total,
         r.clean_before, r.clean_after, r.clean_total, r.overlap_count, r.created_at
  from public.runs r
  where r.id = run_id
$$;
revoke execute on function public.get_run(text) from public;
grant execute on function public.get_run(text) to anon, authenticated;
