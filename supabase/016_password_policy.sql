-- Password policy: a password is valid for 6 months; an initial / admin-set password must be changed on
-- first sign-in; the new password may not repeat the last 3 (the current one and the 2 before it).
-- The 6-month and first-sign-in checks are done in the app, using profiles.password_changed_at
-- (null = must change now).

alter table public.profiles add column if not exists password_changed_at timestamptz;

-- Existing users: whoever still has the default 123456 must change it; everyone else starts a fresh 6 months.
update public.profiles p set password_changed_at = now()
from auth.users u
where u.id = p.id and p.password_changed_at is null
  and u.encrypted_password <> extensions.crypt('123456', u.encrypted_password);

-- Old password hashes (bcrypt, never plain text). Nobody reads this table from the app.
create table if not exists public.password_history (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  hash       text not null,
  created_at timestamptz not null default now()
);
create index if not exists password_history_user on public.password_history (user_id, created_at desc);
alter table public.password_history enable row level security;
revoke all on public.password_history from anon, authenticated;
grant all on public.password_history to service_role;

-- Any password change (admin reset, or by any route other than change_my_password) records the old hash
-- and marks the password as "must change"; change_my_password then sets the date.
create or replace function public.on_password_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.encrypted_password is not null and old.encrypted_password <> '' then
    insert into password_history (user_id, hash) values (old.id, old.encrypted_password);
  end if;
  update profiles set password_changed_at = null where id = new.id;
  return new;
end;
$$;

drop trigger if exists on_password_change on auth.users;
create trigger on_password_change after update of encrypted_password on auth.users
  for each row when (old.encrypted_password is distinct from new.encrypted_password)
  execute function public.on_password_change();

-- The only way the app changes a password: checks the current one and the last 3, then saves.
create or replace function public.change_my_password(p_current text, p_new text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  cur text;
begin
  select encrypted_password into cur from auth.users where id = auth.uid();
  if cur is null then raise exception 'לא מחובר'; end if;
  if crypt(p_current, cur) <> cur then raise exception 'הסיסמה הנוכחית שגויה'; end if;
  if length(coalesce(p_new, '')) < 6 then raise exception 'הסיסמה החדשה קצרה מדי (לפחות 6 תווים)'; end if;
  if crypt(p_new, cur) = cur or exists (
    select 1 from (
      select hash from password_history where user_id = auth.uid() order by created_at desc limit 2
    ) h where crypt(p_new, h.hash) = h.hash
  ) then
    raise exception 'אי אפשר לחזור על אחת מ-3 הסיסמאות האחרונות';
  end if;

  update auth.users set encrypted_password = crypt(p_new, gen_salt('bf', 10)), updated_at = now()
  where id = auth.uid();
  update profiles set password_changed_at = now() where id = auth.uid();
end;
$$;
revoke execute on function public.change_my_password(text, text) from public, anon;
grant execute on function public.change_my_password(text, text) to authenticated;
