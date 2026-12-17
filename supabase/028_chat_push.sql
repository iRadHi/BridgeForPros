-- Chat push notifications: a new message is pushed to the recipient's devices only when they are not
-- looking at the app. The app keeps focused_until a little ahead while it is in front (and clears it
-- when it goes to the background); if the app is closed without a word, it simply runs out.
alter table public.chat_status add column if not exists focused_until timestamptz;
-- One push per message (the send-push function claims it).
alter table public.chat_messages add column if not exists push_sent_at timestamptz;

create or replace function public.chat_set_focus(p_focused boolean) returns void
language sql security definer set search_path = public as $$
  insert into chat_status (user_id, focused_until)
  values (auth.uid(), case when p_focused then now() + interval '90 seconds' end)
  on conflict (user_id) do update set focused_until = excluded.focused_until
$$;
revoke execute on function public.chat_set_focus(boolean) from public, anon;
grant execute on function public.chat_set_focus(boolean) to authenticated;
