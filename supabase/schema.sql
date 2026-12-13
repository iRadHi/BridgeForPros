-- =====================================================================
-- Bridge Homework – database schema
-- Run once in Supabase: Dashboard → SQL Editor → New query → paste → Run
-- =====================================================================

-- ---------- Tables ----------------------------------------------------

create table public.profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  username   text unique not null,
  full_name  text not null default '',
  role       text not null default 'player' check (role in ('admin','coach','player')),
  coach_id   uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.homeworks (
  id           uuid primary key default gen_random_uuid(),
  coach_id     uuid not null references public.profiles(id) on delete cascade,
  title        text not null,
  instructions text not null default '',
  due_date     date,
  published    boolean not null default false,
  created_at   timestamptz not null default now()
);

create table public.homework_players (
  homework_id uuid references public.homeworks(id) on delete cascade,
  player_id   uuid references public.profiles(id) on delete cascade,
  primary key (homework_id, player_id)
);

-- A homework contains sections (tasks): a question set, or a task (site / reading) with done + note
create table public.tasks (
  id          uuid primary key default gen_random_uuid(),
  homework_id uuid not null references public.homeworks(id) on delete cascade,
  kind        text not null check (kind in ('question_set','external')),
  title       text not null,
  url         text,
  instructions text not null default '',
  position    int not null default 0
);

create table public.questions (
  id         uuid primary key default gen_random_uuid(),
  task_id    uuid not null references public.tasks(id) on delete cascade,
  position   int not null default 0,
  label      text not null default '',
  prompt     text not null default '',
  image_paths text[] not null default '{}'  -- paths inside storage bucket 'question-images'
);

-- Kept in a separate table so players only see it after grading
create table public.question_solutions (
  question_id uuid primary key references public.questions(id) on delete cascade,
  solution    text not null default ''
);

create table public.answers (
  id            uuid primary key default gen_random_uuid(),
  question_id   uuid not null references public.questions(id) on delete cascade,
  player_id     uuid not null references public.profiles(id) on delete cascade,
  answer        text not null default '',
  updated_at    timestamptz not null default now(),
  grade         text check (grade in ('correct','partial','wrong')),
  grade_comment text not null default '',
  graded_at     timestamptz,
  unique (question_id, player_id)
);

create table public.task_completions (
  task_id    uuid references public.tasks(id) on delete cascade,
  player_id  uuid references public.profiles(id) on delete cascade,
  done       boolean not null default false,
  note       text not null default '',
  done_at    timestamptz,
  primary key (task_id, player_id)
);

create table public.submissions (
  homework_id  uuid references public.homeworks(id) on delete cascade,
  player_id    uuid references public.profiles(id) on delete cascade,
  submitted_at timestamptz,
  feedback     text not null default '',
  feedback_at  timestamptz,
  primary key (homework_id, player_id)
);

-- Contact email (for future notifications). Separate table: only admin + self can read.
create table public.user_emails (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  email   text not null
);

-- ---------- Helper functions (security definer = bypass RLS inside) ---

create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select role from profiles where id = auth.uid()
$$;

create or replace function public.my_coach_id() returns uuid
language sql stable security definer set search_path = public as $$
  select coach_id from profiles where id = auth.uid()
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role = 'admin' from profiles where id = auth.uid()), false)
$$;

create or replace function public.is_my_player(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = p and coach_id = auth.uid())
$$;

create or replace function public.can_manage_homework(hw uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin()
      or exists (select 1 from homeworks where id = hw and coach_id = auth.uid())
$$;

create or replace function public.can_see_homework(hw uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.can_manage_homework(hw)
      or exists (select 1 from homework_players hp join homeworks h on h.id = hp.homework_id
                 where hp.homework_id = hw and hp.player_id = auth.uid() and h.published)
$$;

create or replace function public.homework_of_task(t uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select homework_id from tasks where id = t
$$;

create or replace function public.homework_of_question(q uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select t.homework_id from questions qq join tasks t on t.id = qq.task_id where qq.id = q
$$;

-- ---------- New auth user → profile -----------------------------------
-- Always a plain player with no coach: role/coach are set only by the create-user
-- Edge Function (service role), so a direct sign-up can't grant itself a role.
-- A user added by hand in the dashboard becomes a 'player'; promote with:
--   update profiles set role = 'admin' where username = '...';

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, username, full_name, role, coach_id)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'username', split_part(new.email, '@', 1)),
    coalesce(new.raw_user_meta_data->>'full_name', ''),
    'player',
    null
  );
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- Guards: players can't grade, graded answers are locked ----

create or replace function public.guard_answer() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.can_manage_homework(public.homework_of_question(new.question_id)) then
    if new.grade is distinct from old.grade then new.graded_at := now(); end if;
    return new;
  end if;
  -- player
  if old.grade is not null then
    raise exception 'התשובה כבר נבדקה ואי אפשר לערוך אותה';
  end if;
  new.grade := old.grade; new.grade_comment := old.grade_comment; new.graded_at := old.graded_at;
  new.updated_at := now();
  return new;
end $$;

create trigger answers_guard before update on public.answers
  for each row execute function public.guard_answer();

create or replace function public.guard_submission() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.can_manage_homework(new.homework_id) then
    if new.feedback is distinct from old.feedback then new.feedback_at := now(); end if;
    return new;
  end if;
  new.feedback := old.feedback; new.feedback_at := old.feedback_at;
  return new;
end $$;

create trigger submissions_guard before update on public.submissions
  for each row execute function public.guard_submission();

-- ---------- Row Level Security ----------------------------------------

alter table public.profiles           enable row level security;
alter table public.homeworks          enable row level security;
alter table public.homework_players   enable row level security;
alter table public.tasks              enable row level security;
alter table public.questions          enable row level security;
alter table public.question_solutions enable row level security;
alter table public.answers            enable row level security;
alter table public.task_completions   enable row level security;
alter table public.submissions        enable row level security;
alter table public.user_emails        enable row level security;

-- profiles: self, admin, coach sees own players, player sees own coach
create policy profiles_select on public.profiles for select using (
  id = auth.uid() or public.is_admin() or coach_id = auth.uid() or id = public.my_coach_id()
);
create policy profiles_admin_update on public.profiles for update
  using (public.is_admin()) with check (public.is_admin());
create policy profiles_admin_delete on public.profiles for delete using (public.is_admin());

-- user_emails: admin + self only; writes go through the create-user function (service role)
create policy ue_select on public.user_emails for select
  using (user_id = auth.uid() or public.is_admin());

-- homeworks
-- coach_id check is inline: during INSERT ... RETURNING the helper can't see the new row yet
create policy hw_select on public.homeworks for select
  using (coach_id = auth.uid() or public.can_see_homework(id));
create policy hw_insert on public.homeworks for insert
  with check (public.is_admin() or (coach_id = auth.uid() and public.my_role() = 'coach'));
create policy hw_update on public.homeworks for update
  using (public.can_manage_homework(id)) with check (public.can_manage_homework(id));
create policy hw_delete on public.homeworks for delete using (public.can_manage_homework(id));

-- homework_players
create policy hp_select on public.homework_players for select
  using (player_id = auth.uid() or public.can_manage_homework(homework_id));
create policy hp_insert on public.homework_players for insert
  with check (public.can_manage_homework(homework_id) and (public.is_admin() or public.is_my_player(player_id)));
create policy hp_delete on public.homework_players for delete
  using (public.can_manage_homework(homework_id));

-- tasks
create policy tasks_select on public.tasks for select using (public.can_see_homework(homework_id));
create policy tasks_write on public.tasks for all
  using (public.can_manage_homework(homework_id)) with check (public.can_manage_homework(homework_id));

-- questions
create policy q_select on public.questions for select
  using (public.can_see_homework(public.homework_of_task(task_id)));
create policy q_write on public.questions for all
  using (public.can_manage_homework(public.homework_of_task(task_id)))
  with check (public.can_manage_homework(public.homework_of_task(task_id)));

-- solutions: staff always; player only after their answer was graded
create policy sol_select on public.question_solutions for select using (
  public.can_manage_homework(public.homework_of_question(question_id))
  or exists (select 1 from public.answers a
             where a.question_id = question_solutions.question_id
               and a.player_id = auth.uid() and a.grade is not null)
);
create policy sol_write on public.question_solutions for all
  using (public.can_manage_homework(public.homework_of_question(question_id)))
  with check (public.can_manage_homework(public.homework_of_question(question_id)));

-- answers
create policy ans_select on public.answers for select
  using (player_id = auth.uid() or public.can_manage_homework(public.homework_of_question(question_id)));
create policy ans_insert on public.answers for insert
  with check (player_id = auth.uid() and grade is null
              and public.can_see_homework(public.homework_of_question(question_id)));
create policy ans_update on public.answers for update
  using (player_id = auth.uid() or public.can_manage_homework(public.homework_of_question(question_id)));

-- task_completions
create policy tc_select on public.task_completions for select
  using (player_id = auth.uid() or public.can_manage_homework(public.homework_of_task(task_id)));
create policy tc_insert on public.task_completions for insert
  with check (player_id = auth.uid() and public.can_see_homework(public.homework_of_task(task_id)));
create policy tc_update on public.task_completions for update using (player_id = auth.uid());

-- submissions
create policy sub_select on public.submissions for select
  using (player_id = auth.uid() or public.can_manage_homework(homework_id));
create policy sub_insert on public.submissions for insert
  with check ((player_id = auth.uid() and public.can_see_homework(homework_id))
              or public.can_manage_homework(homework_id));
create policy sub_update on public.submissions for update
  using (player_id = auth.uid() or public.can_manage_homework(homework_id));

-- ---------- Storage: question images ----------------------------------
-- Public read (images are bridge diagrams), write only for admin/coach.

insert into storage.buckets (id, name, public) values ('question-images', 'question-images', true)
  on conflict (id) do nothing;

create policy qimg_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'question-images' and public.my_role() in ('admin','coach'));
create policy qimg_update on storage.objects for update to authenticated
  using (bucket_id = 'question-images' and public.my_role() in ('admin','coach'));
create policy qimg_delete on storage.objects for delete to authenticated
  using (bucket_id = 'question-images' and public.my_role() in ('admin','coach'));

-- ---------- Grants (newer Supabase projects don't auto-grant) ---------
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant execute on all functions in schema public to authenticated;
grant all on all tables in schema public to service_role;

-- Storage delete needs a select policy too
create policy qimg_select on storage.objects for select to authenticated
  using (bucket_id = 'question-images' and public.my_role() in ('admin','coach'));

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

-- Solutions with images, revealed to a player per SET once they mark it done and choose to see them.
-- After that, the player's answers in that SET are locked.

alter table public.question_solutions add column if not exists image_paths text[] not null default '{}';
alter table public.task_completions  add column if not exists solutions_viewed_at timestamptz;

-- Has the current player opened the solutions of the SET this question belongs to?
create or replace function public.solutions_seen(q uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from task_completions c join questions qq on qq.task_id = c.task_id
                 where qq.id = q and c.player_id = auth.uid() and c.solutions_viewed_at is not null)
$$;

-- Which SETs of a homework have solutions entered (players can't read solutions before revealing).
create or replace function public.tasks_with_solutions(hw uuid) returns setof uuid
language sql stable security definer set search_path = public as $$
  select distinct q.task_id from question_solutions s join questions q on q.id = s.question_id
  join tasks t on t.id = q.task_id
  where t.homework_id = hw and public.can_see_homework(hw)
    and (s.solution <> '' or cardinality(s.image_paths) > 0)
$$;
revoke execute on function public.tasks_with_solutions(uuid) from public, anon;
grant execute on function public.tasks_with_solutions(uuid) to authenticated;

-- Solutions: staff, graded answers (as before), or the player revealed that SET.
drop policy if exists sol_select on public.question_solutions;
create policy sol_select on public.question_solutions for select using (
  public.can_manage_homework(public.homework_of_question(question_id))
  or public.solutions_seen(question_id)
  or exists (select 1 from public.answers a
             where a.question_id = question_solutions.question_id
               and a.player_id = auth.uid() and a.grade is not null)
);

-- Answers: a player can't write once the SET's solutions are open, and can never set a grade.
drop policy if exists ans_insert on public.answers;
create policy ans_insert on public.answers for insert
  with check (player_id = auth.uid() and grade is null
              and public.can_see_homework(public.homework_of_question(question_id))
              and not public.solutions_seen(question_id));
drop policy if exists ans_update on public.answers;
create policy ans_update on public.answers for update
  using (public.can_manage_homework(public.homework_of_question(question_id))
         or (player_id = auth.uid() and grade is null and not public.solutions_seen(question_id)))
  with check (public.can_manage_homework(public.homework_of_question(question_id))
              or (player_id = auth.uid() and grade is null and not public.solutions_seen(question_id)));

-- Completions: revealing requires done; once revealed the row is frozen (can't untick done).
drop policy if exists tc_insert on public.task_completions;
create policy tc_insert on public.task_completions for insert
  with check (player_id = auth.uid() and public.can_see_homework(public.homework_of_task(task_id))
              and (solutions_viewed_at is null or done));
drop policy if exists tc_update on public.task_completions;
create policy tc_update on public.task_completions for update
  using (player_id = auth.uid() and solutions_viewed_at is null)
  with check (player_id = auth.uid() and (solutions_viewed_at is null or done));

-- Self-grading: after opening a SET's solutions, the player rates each answer (correct / partial / wrong).
-- The coach's grade, when given, takes precedence in scores (handled in the app).
alter table public.answers add column if not exists self_grade text
  check (self_grade in ('correct', 'partial', 'wrong'));

-- The player's answers are locked after seeing solutions, so self-grading goes through this function:
-- it changes only self_grade, and only for the player's own answer in a SET they revealed.
create or replace function public.set_self_grade(p_question uuid, p_grade text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.solutions_seen(p_question) then
    raise exception 'אפשר לדרג רק אחרי צפייה בפתרונות';
  end if;
  if p_grade is not null and p_grade not in ('correct', 'partial', 'wrong') then
    raise exception 'דירוג לא תקין';
  end if;
  insert into answers (question_id, player_id, answer, self_grade)
  values (p_question, auth.uid(), '', p_grade)
  on conflict (question_id, player_id) do update set self_grade = excluded.self_grade;
end;
$$;
revoke execute on function public.set_self_grade(uuid, text) from public, anon;
grant execute on function public.set_self_grade(uuid, text) to authenticated;

-- A player's self-grade is final: once given, only the coach/admin can change the rating
-- (by grading the answer, which overrides the self-grade in scores).

create or replace function public.set_self_grade(p_question uuid, p_grade text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.solutions_seen(p_question) then
    raise exception 'אפשר לדרג רק אחרי צפייה בפתרונות';
  end if;
  if p_grade is null or p_grade not in ('correct', 'partial', 'wrong') then
    raise exception 'דירוג לא תקין';
  end if;
  if exists (select 1 from answers where question_id = p_question and player_id = auth.uid()
             and self_grade is not null) then
    raise exception 'כבר דירגת את השאלה הזו. רק המאמן יכול לשנות את הדירוג.';
  end if;
  perform set_config('bh.self_grading', 'on', true); -- lets the guard trigger accept this one change
  insert into answers (question_id, player_id, answer, self_grade)
  values (p_question, auth.uid(), '', p_grade)
  on conflict (question_id, player_id) do update set self_grade = excluded.self_grade;
end;
$$;

-- Guard: players can't grade, graded answers are locked, and a player can't touch self_grade
-- except through set_self_grade above.
create or replace function public.guard_answer() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.can_manage_homework(public.homework_of_question(new.question_id)) then
    if new.grade is distinct from old.grade then new.graded_at := now(); end if;
    return new;
  end if;
  -- player
  if old.grade is not null then
    raise exception 'התשובה כבר נבדקה ואי אפשר לערוך אותה';
  end if;
  new.grade := old.grade; new.grade_comment := old.grade_comment; new.graded_at := old.graded_at;
  if coalesce(current_setting('bh.self_grading', true), '') <> 'on' then
    new.self_grade := old.self_grade;
  end if;
  new.updated_at := now();
  return new;
end $$;

-- A player can't create an answer that already carries a self-grade.
drop policy if exists ans_insert on public.answers;
create policy ans_insert on public.answers for insert
  with check (player_id = auth.uid() and grade is null and self_grade is null
              and public.can_see_homework(public.homework_of_question(question_id))
              and not public.solutions_seen(question_id));

-- Web Push: one row per device a user allowed notifications on.
-- The app only saves/removes subscriptions; sending is done later by a server (service role) with the VAPID private key.
create table if not exists public.push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  endpoint   text not null unique,
  p256dh     text not null,
  auth       text not null,
  user_agent text,
  created_at timestamptz not null default now()
);

alter table public.push_subscriptions enable row level security;
drop policy if exists ps_own on public.push_subscriptions;
create policy ps_own on public.push_subscriptions for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

revoke all on public.push_subscriptions from anon, authenticated;
grant select, insert, update, delete on public.push_subscriptions to authenticated;
grant all on public.push_subscriptions to service_role;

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

-- When the "homework published" push went out (set by the send-push Edge Function). Sent once per homework.
alter table public.homeworks add column if not exists push_sent_at timestamptz;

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

-- Solution after each question: a SET can reveal solutions one question at a time.
-- The player answers, opens that question's solution, rates themselves, and only then sees the next one.
-- New SETs default to per-question; existing SETs keep the reveal-at-end behaviour.

alter table public.tasks add column if not exists reveal_per_question boolean not null default false;
alter table public.tasks alter column reveal_per_question set default true;

alter table public.answers add column if not exists solution_viewed_at timestamptz;

-- Seen = the player opened the whole SET's solutions, or this question's solution.
create or replace function public.solutions_seen(q uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from task_completions c join questions qq on qq.task_id = c.task_id
                 where qq.id = q and c.player_id = auth.uid() and c.solutions_viewed_at is not null)
      or exists (select 1 from answers a
                 where a.question_id = q and a.player_id = auth.uid() and a.solution_viewed_at is not null)
$$;

-- Open one question's solution (only in a per-question SET). Locks that answer, like the SET reveal.
create or replace function public.reveal_question_solution(p_question uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.can_see_homework(public.homework_of_question(p_question)) then
    raise exception 'אין גישה לשאלה';
  end if;
  if not exists (select 1 from questions q join tasks t on t.id = q.task_id
                 where q.id = p_question and t.reveal_per_question) then
    raise exception 'ב-SET הזה הפתרונות נפתחים רק בסיום';
  end if;
  perform set_config('bh.revealing', 'on', true); -- lets the guard trigger accept this one change
  insert into answers (question_id, player_id, answer, solution_viewed_at)
  values (p_question, auth.uid(), '', now())
  on conflict (question_id, player_id)
  do update set solution_viewed_at = coalesce(answers.solution_viewed_at, now());
end;
$$;
revoke execute on function public.reveal_question_solution(uuid) from public, anon;
grant execute on function public.reveal_question_solution(uuid) to authenticated;

-- Guard: as before, plus a player can't touch solution_viewed_at except through the function above.
create or replace function public.guard_answer() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.can_manage_homework(public.homework_of_question(new.question_id)) then
    if new.grade is distinct from old.grade then new.graded_at := now(); end if;
    return new;
  end if;
  -- player
  if old.grade is not null then
    raise exception 'התשובה כבר נבדקה ואי אפשר לערוך אותה';
  end if;
  new.grade := old.grade; new.grade_comment := old.grade_comment; new.graded_at := old.graded_at;
  if coalesce(current_setting('bh.self_grading', true), '') <> 'on' then
    new.self_grade := old.self_grade;
  end if;
  if coalesce(current_setting('bh.revealing', true), '') <> 'on' then
    new.solution_viewed_at := old.solution_viewed_at;
  end if;
  new.updated_at := now();
  return new;
end $$;

-- A player can't create an answer that is already marked as revealed.
drop policy if exists ans_insert on public.answers;
create policy ans_insert on public.answers for insert
  with check (player_id = auth.uid() and grade is null and self_grade is null and solution_viewed_at is null
              and public.can_see_homework(public.homework_of_question(question_id))
              and not public.solutions_seen(question_id));

-- Daily challenge: a task (not a question set) the player does N times, marking the day of each time.
-- The days offered run from the previous homework's due date to this homework's due date (at least 7 days).

alter table public.tasks add column if not exists target_count int check (target_count > 0);

create table if not exists public.task_days (
  task_id    uuid references public.tasks(id) on delete cascade,
  player_id  uuid references public.profiles(id) on delete cascade,
  day        date not null,
  created_at timestamptz not null default now(),
  primary key (task_id, player_id, day)
);
alter table public.task_days enable row level security;
grant select, insert, delete on public.task_days to authenticated;

-- The day range of a homework: from the same coach's previous published due date to this due date,
-- stretched back to 7 days if shorter. No due date: 7 days from when the homework was created.
create or replace function public.challenge_window(hw uuid)
returns table (start_day date, end_day date)
language sql stable security definer set search_path = public as $$
  with h as (
    select coach_id, id, coalesce(due_date, created_at::date + 6) as end_day
    from homeworks where id = hw and public.can_see_homework(hw)
  ), p as (
    select max(o.due_date) as prev from homeworks o, h
    where o.coach_id = h.coach_id and o.id <> h.id and o.published and o.due_date < h.end_day
  )
  select least(coalesce(p.prev, h.end_day - 6), h.end_day - 6), h.end_day from h, p
$$;
revoke execute on function public.challenge_window(uuid) from public, anon;
grant execute on function public.challenge_window(uuid) to authenticated;

-- Player marks/unmarks own days (in the range, not in the future); staff and the player read them.
drop policy if exists td_select on public.task_days;
create policy td_select on public.task_days for select
  using (player_id = auth.uid() or public.can_manage_homework(public.homework_of_task(task_id)));
drop policy if exists td_insert on public.task_days;
create policy td_insert on public.task_days for insert
  with check (player_id = auth.uid()
              and public.can_see_homework(public.homework_of_task(task_id))
              and exists (select 1 from tasks t where t.id = task_id and t.target_count is not null)
              and day <= (now() at time zone 'Asia/Jerusalem')::date
              and exists (select 1 from public.challenge_window(public.homework_of_task(task_id)) w
                          where day between w.start_day and w.end_day));
drop policy if exists td_delete on public.task_days;
create policy td_delete on public.task_days for delete
  using (player_id = auth.uid());
