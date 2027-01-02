-- create hosted_quota: the shared daily counter for hosted runs.
-- One row per identity per UTC day, shared by every server instance. The day is the UTC calendar day,
-- which starts at 7:00 PM Eastern while Eastern is on standard time.
--
-- The table is private: row level security is on, there is no policy, and anon and authenticated get no
-- grant, so nobody can read or write it through the Data API. The server reaches it only through the two
-- SECURITY DEFINER functions below. Each works on the ONE identity it is given and never returns another
-- identity's row.
--
-- identity is "u:<64 hex>" for a signed-in user and "ip:<64 hex>" for an anonymous visitor. The server sends
-- a hash (HMAC-SHA-256 of the user id or the IP address), so no raw IP address or user id is stored.
create table public.hosted_quota (
  identity text not null check (identity ~ '^(u|ip):[0-9a-f]{64}$'),
  day      date not null,
  used     int  not null check (used >= 0),
  primary key (identity, day)
);
alter table public.hosted_quota enable row level security;
-- No policy and no grant for anon or authenticated: the functions below (owner rights) are the only way in.
revoke all on public.hosted_quota from public, anon, authenticated;
-- Takes one hosted run for an identity, atomically.
--   insert ... on conflict (identity, day) do update set used = used + 1 where used < limit
-- If the row is already at its limit the update does not run: nothing is incremented and allowed is false.
-- The limit comes from the identity's kind, never from the caller: 10 for "u:" (signed in), 5 for "ip:"
-- (anonymous). The day comes from the database clock, in UTC.
create function public.consume_hosted_run(p_identity text)
returns table (allowed boolean, used_count int, daily_limit int, quota_day date)
language plpgsql security definer set search_path = ''
as $$
declare
  v_day   date := (now() at time zone 'utc')::date;
  v_limit int;
  v_used  int;
begin
  if p_identity is null or p_identity !~ '^(u|ip):[0-9a-f]{64}$' then
    raise exception 'invalid identity' using errcode = '22023';
  end if;
  v_limit := case when p_identity like 'u:%' then 10 else 5 end;
  insert into public.hosted_quota as q (identity, day, used)
  values (p_identity, v_day, 1)
  on conflict (identity, day) do update set used = q.used + 1
    where q.used < v_limit
  returning q.used into v_used;
  if found then
    allowed := true;
  else
    -- At the limit: the row was not changed. Report what it holds.
    allowed := false;
    select q.used into v_used from public.hosted_quota q where q.identity = p_identity and q.day = v_day;
  end if;
  -- Keep the table small: now and then, drop rows from earlier days.
  if random() < 0.02 then
    delete from public.hosted_quota q where q.day < v_day - 2;
  end if;
  used_count := coalesce(v_used, 0);
  daily_limit := v_limit;
  quota_day := v_day;
  return next;
end;
$$;
-- Reads today's count for an identity and never changes it. No row means 0 used.
create function public.peek_hosted_run(p_identity text)
returns table (used_count int, daily_limit int, quota_day date)
language sql stable security definer set search_path = ''
as $$
  select coalesce(
           (select q.used from public.hosted_quota q
             where q.identity = p_identity and q.day = (now() at time zone 'utc')::date),
           0),
         case when p_identity like 'u:%' then 10 else 5 end,
         (now() at time zone 'utc')::date
$$;
revoke execute on function public.consume_hosted_run(text) from public;
revoke execute on function public.peek_hosted_run(text) from public;
grant execute on function public.consume_hosted_run(text) to anon, authenticated;
grant execute on function public.peek_hosted_run(text) to anon, authenticated;
