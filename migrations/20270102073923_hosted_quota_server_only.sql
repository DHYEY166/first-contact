-- hosted quota server only: the shared daily counter is reached by the app's server, never by a browser.
--
-- The first migration granted execute on the two counter functions to anon and authenticated, so anyone
-- holding the publishable key (it is public) could call them through /rest/rpc, for example to use up
-- another caller's hosted runs. From now on only service_role can: a SigV4-signed request from server code
-- (createClient(url, { awsCredentialsProvider })), with no key. The table itself stays private: row level
-- security on, no policy, no grant to anon or authenticated.
revoke execute on function public.consume_hosted_run(text) from public, anon, authenticated;
revoke execute on function public.peek_hosted_run(text) from public, anon, authenticated;
grant execute on function public.consume_hosted_run(text) to service_role;
grant execute on function public.peek_hosted_run(text) to service_role;
-- Gives one hosted run back, for a request that consumed a unit and then ended with the deadline 504
-- (the caller got no questions). Today's UTC row goes down by 1, never below 0. No row: nothing happens.
-- SECURITY DEFINER with an empty search_path, like the other two; service_role only.
create function public.refund_hosted_run(p_identity text)
returns table (used_count int, quota_day date)
language plpgsql security definer set search_path = ''
as $$
declare
  v_day  date := (now() at time zone 'utc')::date;
  v_used int;
begin
  if p_identity is null or p_identity !~ '^(u|ip):[0-9a-f]{64}$' then
    raise exception 'invalid identity' using errcode = '22023';
  end if;
  update public.hosted_quota q
     set used = q.used - 1
   where q.identity = p_identity and q.day = v_day and q.used > 0
  returning q.used into v_used;
  used_count := coalesce(v_used, 0);
  quota_day := v_day;
  return next;
end;
$$;
revoke execute on function public.refund_hosted_run(text) from public, anon, authenticated;
grant execute on function public.refund_hosted_run(text) to service_role;
