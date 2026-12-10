-- Also log returning users: Supabase keeps people signed in for weeks, so a password sign-in
-- (kind 'login', written by the auth.sessions trigger) is rare. The app calls log_visit() on every
-- open; it writes a 'visit' row unless this user already has any row from the last 30 minutes.
-- IP and browser come from the request headers on the server, so the client can't fake them.
alter table public.login_events add column if not exists kind text not null default 'login';
create index if not exists login_events_user_created on public.login_events (user_id, created_at desc);

create or replace function public.log_visit() returns void
language plpgsql security definer set search_path = public as $$
declare
  h json := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::json;
begin
  if auth.uid() is null then return; end if;
  -- Two tabs opening at once shouldn't both log.
  perform pg_advisory_xact_lock(hashtext('log_visit:' || auth.uid()::text));
  if exists (
    select 1 from login_events
    where user_id = auth.uid() and created_at > now() - interval '30 minutes'
  ) then return; end if;

  insert into login_events (user_id, role, kind, ip, user_agent)
  select p.id, p.role, 'visit',
         nullif(trim(split_part(coalesce(h->>'x-forwarded-for', ''), ',', 1)), ''),
         h->>'user-agent'
  from profiles p where p.id = auth.uid();
end;
$$;

revoke execute on function public.log_visit() from public, anon;
grant execute on function public.log_visit() to authenticated;
