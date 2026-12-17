-- Admins join the chat too: everyone (admin, coach, player) can chat with everyone else.

create or replace function public.can_chat_with(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null
     and exists (select 1 from profiles where id = p and id <> auth.uid())
$$;

create or replace function public.chat_contacts()
returns table (id uuid, full_name text, username text, role text, status_text text)
language sql stable security definer set search_path = public as $$
  select p.id, p.full_name, p.username, p.role, coalesce(s.status_text, '')
  from profiles p left join chat_status s on s.user_id = p.id
  where auth.uid() is not null and p.id <> auth.uid()
  order by coalesce(nullif(p.full_name, ''), p.username)
$$;
