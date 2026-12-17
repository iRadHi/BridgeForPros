-- Chat between players and coaches (admins are not part of the chat).
-- Online / offline comes from Supabase Realtime Presence in the app; an invisible user simply doesn't
-- announce themselves. This table keeps each user's status line and visibility.
create table if not exists public.chat_status (
  user_id     uuid primary key default auth.uid() references public.profiles(id) on delete cascade,
  status_text text not null default '' check (char_length(status_text) <= 140),
  invisible   boolean not null default false,
  updated_at  timestamptz not null default now()
);

create table if not exists public.chat_messages (
  id           uuid primary key default gen_random_uuid(),
  sender_id    uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  body         text not null check (char_length(body) between 1 and 4000),
  reply_to     uuid references public.chat_messages(id) on delete set null,
  created_at   timestamptz not null default now(),
  read_at      timestamptz,
  check (sender_id <> recipient_id)
);
create index if not exists chat_messages_recipient on public.chat_messages (recipient_id, created_at desc);
create index if not exists chat_messages_sender on public.chat_messages (sender_id, created_at desc);

-- Both sides must be a player or a coach.
create or replace function public.can_chat_with(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role <> 'admin' from profiles where id = auth.uid()), false)
     and exists (select 1 from profiles where id = p and role <> 'admin' and id <> auth.uid())
$$;

alter table public.chat_status enable row level security;
drop policy if exists cs_own on public.chat_status;
create policy cs_own on public.chat_status for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

alter table public.chat_messages enable row level security;
drop policy if exists cm_select on public.chat_messages;
create policy cm_select on public.chat_messages for select
  using (sender_id = auth.uid() or recipient_id = auth.uid());
drop policy if exists cm_insert on public.chat_messages;
create policy cm_insert on public.chat_messages for insert
  with check (
    sender_id = auth.uid()
    and read_at is null
    and public.can_chat_with(recipient_id)
    and (reply_to is null or exists (
      select 1 from chat_messages m where m.id = chat_messages.reply_to
        and ((m.sender_id = auth.uid() and m.recipient_id = chat_messages.recipient_id)
          or (m.recipient_id = auth.uid() and m.sender_id = chat_messages.recipient_id))))
  );
-- No update/delete by users: reading goes through chat_mark_read().

revoke all on public.chat_status, public.chat_messages from anon, authenticated;
grant select, insert, update on public.chat_status to authenticated;
grant select, insert on public.chat_messages to authenticated;
grant all on public.chat_status, public.chat_messages to service_role;

-- The people I can chat with, with their status line (never their visibility setting).
create or replace function public.chat_contacts()
returns table (id uuid, full_name text, username text, role text, status_text text)
language sql stable security definer set search_path = public as $$
  select p.id, p.full_name, p.username, p.role, coalesce(s.status_text, '')
  from profiles p left join chat_status s on s.user_id = p.id
  where p.role <> 'admin' and p.id <> auth.uid()
    and coalesce((select role <> 'admin' from profiles where id = auth.uid()), false)
  order by coalesce(nullif(p.full_name, ''), p.username)
$$;
revoke execute on function public.chat_contacts() from public, anon;
grant execute on function public.chat_contacts() to authenticated;

-- Mark everything p_other sent me as read.
create or replace function public.chat_mark_read(p_other uuid) returns void
language sql security definer set search_path = public as $$
  update chat_messages set read_at = now()
  where recipient_id = auth.uid() and sender_id = p_other and read_at is null
$$;
revoke execute on function public.chat_mark_read(uuid) from public, anon;
grant execute on function public.chat_mark_read(uuid) to authenticated;

-- Live delivery of new messages and read receipts (Realtime applies the select policy above).
do $$ begin
  alter publication supabase_realtime add table public.chat_messages;
exception when duplicate_object then null;
end $$;
