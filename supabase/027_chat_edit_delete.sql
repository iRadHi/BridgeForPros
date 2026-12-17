-- Chat: the sender may edit or delete their message up to 30 minutes after sending.
-- An edit is marked (edited_at). A delete clears the text (it isn't kept anywhere) and leaves
-- "message deleted" in its place.
alter table public.chat_messages
  add column if not exists edited_at timestamptz,
  add column if not exists deleted_at timestamptz;

alter table public.chat_messages drop constraint if exists chat_messages_body_check;
alter table public.chat_messages add constraint chat_messages_body_check check (
  (deleted_at is null and char_length(body) between 1 and 4000)
  or (deleted_at is not null and body = '')
);

create or replace function public.chat_edit_message(p_id uuid, p_body text)
returns public.chat_messages
language plpgsql security definer set search_path = public as $$
declare
  b text := trim(coalesce(p_body, ''));
  m chat_messages;
begin
  if char_length(b) not between 1 and 4000 then
    raise exception 'ההודעה ריקה או ארוכה מדי';
  end if;
  update chat_messages set body = b, edited_at = now()
  where id = p_id and sender_id = auth.uid() and deleted_at is null
    and created_at > now() - interval '30 minutes'
  returning * into m;
  if m.id is null then
    raise exception 'אפשר לערוך רק הודעה שלך, עד 30 דקות מהשליחה';
  end if;
  return m;
end;
$$;
revoke execute on function public.chat_edit_message(uuid, text) from public, anon;
grant execute on function public.chat_edit_message(uuid, text) to authenticated;

create or replace function public.chat_delete_message(p_id uuid)
returns public.chat_messages
language plpgsql security definer set search_path = public as $$
declare
  m chat_messages;
begin
  -- Nothing is left to read, so an unread deleted message no longer counts as unread.
  update chat_messages set body = '', deleted_at = now(), read_at = coalesce(read_at, now())
  where id = p_id and sender_id = auth.uid() and deleted_at is null
    and created_at > now() - interval '30 minutes'
  returning * into m;
  if m.id is null then
    raise exception 'אפשר למחוק רק הודעה שלך, עד 30 דקות מהשליחה';
  end if;
  return m;
end;
$$;
revoke execute on function public.chat_delete_message(uuid) from public, anon;
grant execute on function public.chat_delete_message(uuid) to authenticated;
