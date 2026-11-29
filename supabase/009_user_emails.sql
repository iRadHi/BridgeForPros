-- Contact email per user (for future notifications).
-- Separate table so only the admin and the user themself can read it –
-- coaches and players never see other people's emails.
create table if not exists public.user_emails (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  email   text not null
);
alter table public.user_emails enable row level security;
create policy ue_select on public.user_emails for select
  using (user_id = auth.uid() or public.is_admin());
-- Writes go only through the create-user Edge Function (service role).
grant select on public.user_emails to authenticated;
grant all on public.user_emails to service_role;
