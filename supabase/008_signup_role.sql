-- Security: a new auth user is always created as a plain player with no coach.
-- Role and coach are set only by the create-user Edge Function (service role),
-- so someone signing up directly can't make themselves admin or coach.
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
