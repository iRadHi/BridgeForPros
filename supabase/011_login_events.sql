-- Login history, admin-only. Each successful sign-in creates a row in auth.sessions;
-- a trigger copies it here (sessions themselves are deleted on sign-out).
-- IP and browser come from Supabase Auth on the server, so the client can't fake them.
create table if not exists public.login_events (
  id         bigint generated always as identity primary key,
  user_id    uuid references public.profiles(id) on delete cascade,
  role       text,
  created_at timestamptz not null default now(),
  ip         text,
  user_agent text
);
create index if not exists login_events_created_at on public.login_events (created_at desc);

alter table public.login_events enable row level security;
drop policy if exists le_select on public.login_events;
create policy le_select on public.login_events for select using (public.is_admin());

-- Read-only for signed-in users (RLS limits it to admin); only the trigger writes.
revoke all on public.login_events from anon, authenticated;
grant select on public.login_events to authenticated;
grant all on public.login_events to service_role;

create or replace function public.log_login() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into login_events (user_id, role, created_at, ip, user_agent)
  select new.user_id, p.role, coalesce(new.created_at, now()), host(new.ip), new.user_agent
  from profiles p where p.id = new.user_id;
  return new;
exception when others then
  return new; -- never block a sign-in because of logging
end;
$$;

drop trigger if exists on_session_created on auth.sessions;
create trigger on_session_created after insert on auth.sessions
  for each row execute function public.log_login();
