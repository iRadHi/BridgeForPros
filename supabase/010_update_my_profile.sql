-- Let any signed-in user update their own display name and contact email.
-- Role, coach and username stay admin-only. Passwords change through Supabase Auth.
create or replace function public.update_my_profile(p_full_name text, p_email text)
returns void
language plpgsql security definer set search_path = public as $$
declare
  e text := nullif(trim(p_email), '');
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  if e is not null and e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'כתובת האימייל לא תקינה';
  end if;

  update profiles set full_name = trim(coalesce(p_full_name, '')) where id = auth.uid();

  if e is null then
    delete from user_emails where user_id = auth.uid();
  else
    insert into user_emails (user_id, email) values (auth.uid(), e)
    on conflict (user_id) do update set email = excluded.email;
  end if;
end;
$$;

revoke execute on function public.update_my_profile(text, text) from public, anon;
grant execute on function public.update_my_profile(text, text) to authenticated;
