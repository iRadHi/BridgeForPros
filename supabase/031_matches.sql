-- Matches: real tournament boards (030_boards.sql) played by people and bots, scored against the field.
-- See MATCHES.md. Everything goes through the functions below: they check whose turn it is and that a
-- call or card is legal, and give each person only the hands they may see. No table is open to users,
-- except reading the match chat (for live delivery).

create table if not exists public.matches (
  id         uuid primary key default gen_random_uuid(),
  created_by uuid not null references public.profiles(id) on delete cascade,
  title      text not null check (char_length(title) between 1 and 80),
  -- online = one table, everyone together; turns = the same table, each in their own time;
  -- solo = everyone plays the boards alone with three bots, and results are compared
  mode       text not null check (mode in ('online','turns','solo')),
  scoring    text not null default 'imp' check (scoring in ('imp','mp')),
  bidding    text not null default 'full' check (bidding in ('full','contract')),
  n_boards   int  not null check (n_boards between 1 and 32),
  deadline   date,
  started_at timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists public.match_players (
  match_id uuid not null references public.matches(id) on delete cascade,
  user_id  uuid not null references public.profiles(id) on delete cascade,
  table_no int  not null default 1 check (table_no in (1, 2)),
  seat     text check (seat in ('N','E','S','W')),       -- null in solo (everyone sits South)
  status   text not null default 'invited' check (status in ('invited','accepted','declined')),
  primary key (match_id, user_id)
);
create index if not exists match_players_user on public.match_players (user_id);
create table if not exists public.match_boards (
  match_id uuid not null references public.matches(id) on delete cascade,
  n        int  not null,
  board_id int  not null references public.boards(id),
  primary key (match_id, n)
);
create table if not exists public.match_tables (
  id        uuid primary key default gen_random_uuid(),
  match_id  uuid not null references public.matches(id) on delete cascade,
  n         int  not null,
  table_no  int  not null default 1,
  owner     uuid references public.profiles(id) on delete cascade,  -- solo: whose table
  seats     jsonb not null,              -- {"N": user id or null (bot), …}
  covered   text[] not null default '{}', -- people's seats a bot plays for now (they went away)
  calls     text[] not null default '{}',
  alerts    jsonb not null default '{}', -- {"<index of the call>": explanation}
  cards     text[] not null default '{}',
  status    text not null default 'bidding' check (status in ('bidding','play','done')),
  contract  text, declarer text,         -- '' = passed out
  turn      text,
  tricks    int, score int,              -- declarer's tricks; score for N-S
  claimed   boolean not null default false,
  imps      numeric, mp numeric,         -- N-S against the field
  claim     jsonb, undo jsonb,           -- a request waiting for the opponents
  v         int not null default 0,      -- goes up with every change
  turn_at   timestamptz not null default now(),
  done_at   timestamptz,
  unique nulls not distinct (match_id, n, table_no, owner)
);
create table if not exists public.match_messages (
  id         uuid primary key default gen_random_uuid(),
  match_id   uuid not null references public.matches(id) on delete cascade,
  sender_id  uuid not null references public.profiles(id) on delete cascade,
  body       text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index if not exists match_messages_match on public.match_messages (match_id, created_at);

alter table public.matches enable row level security;
alter table public.match_players enable row level security;
alter table public.match_boards enable row level security;
alter table public.match_tables enable row level security;
alter table public.match_messages enable row level security;
revoke all on public.matches, public.match_players, public.match_boards, public.match_tables, public.match_messages from anon, authenticated;
grant all on public.matches, public.match_players, public.match_boards, public.match_tables, public.match_messages to service_role;

-- ---------- bridge ----------------------------------------------------

create or replace function public.br_seat(s text, k int) returns text
language sql immutable as $$ select substr('NESW', (strpos('NESW', s) - 1 + k) % 4 + 1, 1) $$;
create or replace function public.br_same(a text, b text) returns boolean
language sql immutable as $$ select (strpos('NESW', a) - strpos('NESW', b)) % 2 = 0 $$;
create or replace function public.br_bid_rank(c text) returns int
language sql immutable as $$ select case when c ~ '^[1-7][CDHSN]$' then (substr(c,1,1)::int - 1) * 5 + strpos('CDHSN', substr(c,2,1)) end $$;

create or replace function public.br_auction_over(c text[]) returns boolean
language sql immutable as $$
  select cardinality(c) >= 4 and c[cardinality(c)-2:] = array['P','P','P']
$$;

create or replace function public.br_legal_call(c text[], x text) returns boolean
language plpgsql immutable as $$
declare i int; k int := 0; last text;
begin
  if br_auction_over(c) then return false; end if;
  if x = 'P' then return true; end if;
  if x ~ '^[1-7][CDHSN]$' then
    select max(br_bid_rank(q)) into i from unnest(c) q;
    return i is null or br_bid_rank(x) > i;
  end if;
  if x not in ('X','XX') then return false; end if;
  for i in reverse cardinality(c)..1 loop
    exit when c[i] <> 'P';
    k := k + 1;
  end loop;
  if k >= cardinality(c) or k % 2 = 1 then return false; end if;
  last := c[cardinality(c) - k];
  return case x when 'X' then last ~ '^[1-7]' else last = 'X' end;
end $$;

-- Contract and declarer of a finished auction ('' when passed out).
create or replace function public.br_contract(dealer text, c text[], out contract text, out declarer text)
language plpgsql immutable as $$
declare i int; l int := 0; dbl text := '';
begin
  for i in 1..cardinality(c) loop
    if c[i] ~ '^[1-7]' then l := i; dbl := ''; elsif c[i] <> 'P' then dbl := c[i]; end if;
  end loop;
  contract := '';
  if l = 0 then return; end if;
  contract := c[l] || dbl;
  for i in 1..l loop
    if (l - i) % 2 = 0 and c[i] ~ '^[1-7]' and substr(c[i],2,1) = substr(c[l],2,1) then
      declarer := br_seat(dealer, i - 1); return;
    end if;
  end loop;
end $$;

-- Whose turn it is after these cards, the suit to follow (null = leading) and declarer's tricks so far.
create or replace function public.br_play(contract text, declarer text, cards text[], out turn text, out led text, out tricks int, out seats text[])
language plpgsql immutable as $$
declare i int; best text; best_seat text; tr text := nullif(substr(contract,2,1),'N'); r constant text := 'AKQJT98765432';
begin
  turn := br_seat(declarer, 1); tricks := 0; seats := '{}';
  for i in 1..cardinality(cards) loop
    seats := seats || turn;
    if i % 4 = 1 then led := substr(cards[i],1,1); best := cards[i]; best_seat := turn;
    elsif (substr(cards[i],1,1) = substr(best,1,1) and strpos(r, substr(cards[i],2,1)) < strpos(r, substr(best,2,1)))
       or (substr(cards[i],1,1) <> substr(best,1,1) and substr(cards[i],1,1) = tr) then
      best := cards[i]; best_seat := turn;
    end if;
    if i % 4 = 0 then
      turn := best_seat; led := null;
      if br_same(best_seat, declarer) then tricks := tricks + 1; end if;
    else turn := br_seat(turn, 1);
    end if;
  end loop;
end $$;

create or replace function public.br_has(hands jsonb, seat text, card text) returns boolean
language sql immutable as $$ select strpos(hands->seat->>(strpos('SHDC', substr(card,1,1)) - 1), substr(card,2,1)) > 0 $$;

-- Duplicate score for N-S.
create or replace function public.br_score(contract text, declarer text, vul text, tricks int) returns int
language plpgsql immutable as $$
declare
  l int; s text; m int; d int; v boolean; p int := 0; t int;
begin
  if contract = '' then return 0; end if;
  l := substr(contract,1,1)::int; s := substr(contract,2,1); m := length(contract) - 2; d := tricks - l - 6;
  v := vul = 'all' or vul = case when declarer in ('N','S') then 'ns' else 'ew' end;
  if d < 0 then
    for i in 1..-d loop
      p := p - case when m = 0 then case when v then 100 else 50 end
                    when i = 1 then case when v then 200 else 100 end
                    when i <= 3 and not v then 200 else 300 end * greatest(m, 1);
    end loop;
  else
    t := ((case when s in ('C','D') then 20 else 30 end) * l + (case when s = 'N' then 10 else 0 end)) * (2 ^ m)::int;
    p := t + case when t >= 100 then case when v then 500 else 300 end else 50 end + 50 * m
       + case l when 6 then case when v then 750 else 500 end when 7 then case when v then 1500 else 1000 end else 0 end
       + d * case when m = 0 then case when s in ('C','D') then 20 else 30 end else (case when v then 200 else 100 end) * m end;
  end if;
  return case when declarer in ('N','S') then p else -p end;
end $$;

create or replace function public.br_imps(diff int) returns int
language sql immutable as $$
  select sign(diff)::int * (select count(*)::int from unnest(array[20,50,90,130,170,220,270,320,370,430,500,600,750,900,1100,1300,1500,1750,2000,2250,2500,3000,3500,4000]) s where abs(diff) >= s)
$$;

-- ---------- who may do what -------------------------------------------

-- 'player' = plays in this match; 'watch' = staff who may look on; null = nothing to do with it.
create or replace function public.match_access(m uuid) returns text
language sql stable security definer set search_path = public as $$
  select case
    when exists (select 1 from match_players where match_id = m and user_id = auth.uid() and status <> 'declined') then 'player'
    when is_admin() then 'watch'
    when my_role() = 'coach' and exists (select 1 from matches where id = m and created_by = auth.uid()) then 'watch'
    when my_role() = 'coach' and exists (select 1 from match_players mp join profiles p on p.id = mp.user_id
                                         where mp.match_id = m and p.coach_id = auth.uid()) then 'watch'
  end
$$;

-- The seat whose player decides now: dummy's cards are declarer's.
create or replace function public.br_controller(t public.match_tables) returns text
language sql immutable as $$
  select case when t.status = 'play' and t.turn = br_seat(t.declarer, 2) then t.declarer else t.turn end
$$;
create or replace function public.br_my_seat(t public.match_tables) returns text
language sql stable set search_path = public as $$
  select key from jsonb_each_text(t.seats) where value = auth.uid()::text limit 1
$$;
create or replace function public.br_is_bot(t public.match_tables, s text) returns boolean
language sql immutable as $$ select (t.seats->>s) is null or s = any(t.covered) $$;

-- Load a table to act on: locked, only for someone sitting at it, and only if nothing changed since.
create or replace function public.br_lock(p_table uuid, p_v int) returns public.match_tables
language plpgsql security definer set search_path = public as $$
declare t match_tables;
begin
  select * into t from match_tables where id = p_table for update;
  if t.id is null or br_my_seat(t) is null then raise exception 'אין לך מקום בשולחן הזה'; end if;
  if p_v is not null and t.v <> p_v then raise exception 'stale'; end if;
  return t;
end $$;

-- ---------- playing ---------------------------------------------------

-- The field a finished table is compared with: the tournament's tables, and every other table that
-- finished the same board here. A ready-made contract is compared only with tables that played it, and
-- (its players didn't bid) doesn't join the field of those who did.
create or replace function public.br_field(p_table uuid)
returns table (contract text, declarer text, tricks int, score int, times int, ours boolean)
language sql stable security definer set search_path = public as $$
  with me as (select t.id, t.contract c, t.declarer d, m.bidding = 'contract' as given, mb.board_id
                from match_tables t join matches m on m.id = t.match_id join match_boards mb on mb.match_id = t.match_id and mb.n = t.n
               where t.id = p_table)
  select r->>0, r->>1, (r->>2)::int, (r->>3)::int, (r->>4)::int, false
    from me join board_results br on br.board_id = me.board_id, jsonb_array_elements(br.results) r
   where not me.given or (r->>0 = me.c and r->>1 = me.d)
  union all
  select coalesce(nullif(t.contract, ''), 'P'), coalesce(t.declarer, ''), coalesce(t.tricks, 0), t.score, 1, true
    from me join match_boards mb on mb.board_id = me.board_id
    join match_tables t on t.match_id = mb.match_id and t.n = mb.n and t.status = 'done' and t.id <> me.id
    join matches m on m.id = t.match_id
   where case when me.given then t.contract = me.c and t.declarer = me.d else m.bidding = 'full' end
$$;

-- Score every table that finished this board against the field as it is now.
create or replace function public.br_rescore(p_board int) returns void
language plpgsql security definer set search_path = public as $$
begin
  -- Two tables finishing the same board together: one after the other.
  perform pg_advisory_xact_lock(31, p_board);
  update match_tables x set imps = q.i, mp = q.p
    from (select t.id, round(coalesce(sum(br_imps(t.score - f.score) * f.times)::numeric / sum(f.times), 0), 2) i,
                 round(coalesce(100 * sum(case when t.score > f.score then 1 when t.score = f.score then 0.5 else 0 end * f.times) / sum(f.times), 50), 1) p
            from match_boards mb join match_tables t on t.match_id = mb.match_id and t.n = mb.n and t.status = 'done'
            left join lateral br_field(t.id) f on true
           where mb.board_id = p_board group by t.id) q
   where x.id = q.id;
end $$;

create or replace function public.br_finish(t public.match_tables, p_tricks int) returns void
language plpgsql security definer set search_path = public as $$
declare b boards;
begin
  select bb.* into b from match_boards mb join boards bb on bb.id = mb.board_id where mb.match_id = t.match_id and mb.n = t.n;
  update match_tables set status = 'done', contract = t.contract, declarer = t.declarer, calls = t.calls, cards = t.cards, alerts = t.alerts,
         tricks = case when t.contract = '' then null else p_tricks end, score = br_score(t.contract, t.declarer, b.vul, p_tricks),
         turn = null, claim = null, undo = null, v = v + 1, done_at = now(), covered = t.covered
   where id = t.id;
  perform br_rescore(b.id);
end $$;

create or replace function public.table_call(p_table uuid, p_v int, p_call text, p_alert text default null) returns void
language plpgsql security definer set search_path = public as $$
declare t match_tables; d text; me text;
begin
  t := br_lock(p_table, p_v); me := br_my_seat(t);
  if t.status <> 'bidding' or t.undo is not null then raise exception 'אי אפשר להכריז עכשיו'; end if;
  if t.turn <> me and not br_is_bot(t, t.turn) then raise exception 'לא תורך'; end if;
  if not br_legal_call(t.calls, p_call) then raise exception 'הכרזה לא חוקית'; end if;
  select b.dealer into d from match_boards mb join boards b on b.id = mb.board_id where mb.match_id = t.match_id and mb.n = t.n;
  if t.turn = me then t.covered := array_remove(t.covered, me); end if;
  if coalesce(trim(p_alert), '') <> '' then t.alerts := t.alerts || jsonb_build_object(cardinality(t.calls)::text, left(trim(p_alert), 200)); end if;
  t.calls := t.calls || p_call;
  if br_auction_over(t.calls) then
    select c.contract, c.declarer into t.contract, t.declarer from br_contract(d, t.calls) c;
    if t.contract = '' then perform br_finish(t, 0); return; end if;
    t.status := 'play'; t.turn := br_seat(t.declarer, 1);
  else t.turn := br_seat(t.turn, 1);
  end if;
  update match_tables set calls = t.calls, alerts = t.alerts, covered = t.covered, status = t.status, contract = t.contract,
         declarer = t.declarer, turn = t.turn, turn_at = now(), v = v + 1 where id = t.id;
end $$;

create or replace function public.table_play(p_table uuid, p_v int, p_card text) returns void
language plpgsql security definer set search_path = public as $$
declare t match_tables; h jsonb; st record; ctl text; me text;
begin
  t := br_lock(p_table, p_v); me := br_my_seat(t);
  if t.status <> 'play' or t.claim is not null or t.undo is not null then raise exception 'אי אפשר לשחק עכשיו'; end if;
  ctl := br_controller(t);
  if ctl <> me and not br_is_bot(t, ctl) then raise exception 'לא תורך'; end if;
  select b.hands into h from match_boards mb join boards b on b.id = mb.board_id where mb.match_id = t.match_id and mb.n = t.n;
  if p_card !~ '^[SHDC][AKQJT2-9]$' or p_card = any(t.cards) or not br_has(h, t.turn, p_card) then raise exception 'הקלף לא ביד הזו'; end if;
  st := br_play(t.contract, t.declarer, t.cards);
  if st.led is not null and substr(p_card,1,1) <> st.led and exists (
       select 1 from regexp_split_to_table(h->t.turn->>(strpos('SHDC', st.led) - 1), '') r where r <> '' and not (st.led || r = any(t.cards)))
  then raise exception 'חובה לשרת בסדרה'; end if;
  if ctl = me then t.covered := array_remove(t.covered, me); end if;
  t.cards := t.cards || p_card;
  st := br_play(t.contract, t.declarer, t.cards);
  if cardinality(t.cards) = 52 then perform br_finish(t, st.tricks); return; end if;
  update match_tables set cards = t.cards, covered = t.covered, turn = st.turn, turn_at = now(), v = v + 1 where id = t.id;
end $$;

-- Claim: my side takes p_tricks of the tricks not finished yet. Every person among the opponents must agree;
-- against two bots the app checks the claim (double-dummy) and answers for them.
create or replace function public.table_claim(p_table uuid, p_v int, p_tricks int) returns void
language plpgsql security definer set search_path = public as $$
declare t match_tables; me text;
begin
  t := br_lock(p_table, p_v); me := br_my_seat(t);
  if t.status <> 'play' or t.claim is not null or t.undo is not null then raise exception 'אי אפשר לתבוע עכשיו'; end if;
  if me = br_seat(t.declarer, 2) then raise exception 'הדומם לא יכול לתבוע'; end if;
  if p_tricks < 0 or p_tricks > 13 - cardinality(t.cards) / 4 then raise exception 'מספר לקיחות לא אפשרי'; end if;
  update match_tables set claim = jsonb_build_object('seat', me, 'tricks', p_tricks, 'ok', '[]'::jsonb), v = v + 1, turn_at = now() where id = t.id;
end $$;

-- Ask to take back my last call or card (and all that followed it).
create or replace function public.table_undo(p_table uuid, p_v int) returns void
language plpgsql security definer set search_path = public as $$
declare t match_tables; me text; d text; k int; st record;
begin
  t := br_lock(p_table, p_v); me := br_my_seat(t);
  if t.status = 'done' or t.claim is not null or t.undo is not null then raise exception 'אי אפשר לבטל עכשיו'; end if;
  if br_is_bot(t, br_seat(me,1)) and br_is_bot(t, br_seat(me,3)) then raise exception 'מול שני בוטים אין ביטול'; end if;
  if t.status = 'bidding' then
    select b.dealer into d from match_boards mb join boards b on b.id = mb.board_id where mb.match_id = t.match_id and mb.n = t.n;
    select max(i) into k from generate_series(1, cardinality(t.calls)) i where br_seat(d, i - 1) = me;
  else
    st := br_play(t.contract, t.declarer, t.cards);
    select max(i) into k from generate_series(1, cardinality(t.cards)) i
     where st.seats[i] <> br_seat(t.declarer,2) and st.seats[i] = me or (me = t.declarer and st.seats[i] = br_seat(me,2));
  end if;
  if k is null then raise exception 'אין מה לבטל'; end if;
  update match_tables set undo = jsonb_build_object('seat', me, 'to', k - 1), v = v + 1, turn_at = now() where id = t.id;
end $$;

-- Answer a claim or an undo. The one who asked may take the request back (p_ok = false).
create or replace function public.table_answer(p_table uuid, p_v int, p_ok boolean) returns void
language plpgsql security definer set search_path = public as $$
declare t match_tables; me text; ask text; ok jsonb; st record; d text; side text[]; need int; mine boolean; rest int;
begin
  t := br_lock(p_table, p_v); me := br_my_seat(t);
  ask := coalesce(t.claim, t.undo)->>'seat';
  if ask is null then raise exception 'אין בקשה פתוחה'; end if;
  side := array[br_seat(ask,1), br_seat(ask,3)];
  select count(*) into need from unnest(side) s where not br_is_bot(t, s);
  mine := me = any(side);
  if not mine and not (me = ask and not p_ok) and need > 0 then raise exception 'רק היריבים יכולים לאשר'; end if;
  if not p_ok then
    update match_tables set claim = null, undo = null, v = v + 1, turn_at = now() where id = t.id; return;
  end if;
  if t.undo is not null then
    if need = 0 then raise exception 'רק היריבים יכולים לאשר'; end if;
    if t.status = 'bidding' then
      select b.dealer into d from match_boards mb join boards b on b.id = mb.board_id where mb.match_id = t.match_id and mb.n = t.n;
      t.calls := t.calls[1:(t.undo->>'to')::int]; t.turn := br_seat(d, cardinality(t.calls));
      select coalesce(jsonb_object_agg(key, value), '{}') into t.alerts from jsonb_each(t.alerts) where key::int < cardinality(t.calls);
    else
      t.cards := t.cards[1:(t.undo->>'to')::int];
      st := br_play(t.contract, t.declarer, t.cards); t.turn := st.turn;
    end if;
    update match_tables set calls = t.calls, alerts = t.alerts, cards = t.cards, turn = t.turn, undo = null, v = v + 1, turn_at = now() where id = t.id;
    return;
  end if;
  ok := t.claim->'ok';
  if mine and not ok ? me then ok := ok || to_jsonb(me); end if;
  if (select count(*) from unnest(side) s where not br_is_bot(t, s) and not ok ? s) > 0 then
    update match_tables set claim = jsonb_set(claim, '{ok}', ok), v = v + 1 where id = t.id; return;
  end if;
  st := br_play(t.contract, t.declarer, t.cards);
  rest := 13 - cardinality(t.cards) / 4;
  update match_tables set claimed = true where id = t.id;
  perform br_finish(t, st.tricks + case when br_same(ask, t.declarer) then (t.claim->>'tricks')::int else rest - (t.claim->>'tricks')::int end);
end $$;

-- Online: the player to act has been gone for three minutes – a bot sits in until they come back.
create or replace function public.table_cover(p_table uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t match_tables; s text;
begin
  t := br_lock(p_table, null);
  if (select mode from matches where id = t.match_id) <> 'online' then raise exception 'רק במשחק אונליין'; end if;
  if t.status = 'done' or t.turn_at > now() - interval '3 minutes' then raise exception 'עוד לא עברו 3 דקות'; end if;
  s := br_controller(t);
  if t.claim is not null or t.undo is not null then
    -- Nobody answered the request: drop it.
    update match_tables set claim = null, undo = null, v = v + 1, turn_at = now() where id = t.id; return;
  end if;
  if br_is_bot(t, s) or s = br_my_seat(t) then return; end if;
  update match_tables set covered = covered || s, v = v + 1 where id = t.id;
end $$;
create or replace function public.table_back(p_table uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t match_tables;
begin
  t := br_lock(p_table, null);
  if br_my_seat(t) = any(t.covered) then
    update match_tables set covered = array_remove(covered, br_my_seat(t)), v = v + 1, turn_at = now() where id = t.id;
  end if;
end $$;

-- ---------- setting up ------------------------------------------------

create or replace function public.match_name(p uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(full_name, ''), username) from profiles where id = p
$$;

-- p_players: [{"user": id, "table": 1, "seat": "S"}, …], the creator among them if they play.
create or replace function public.create_match(p_title text, p_mode text, p_scoring text, p_bidding text, p_boards int, p_deadline date, p_players jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare m uuid; me uuid := auth.uid(); k int;
begin
  if me is null then raise exception 'לא מחובר'; end if;
  if jsonb_array_length(p_players) not between 1 and (case when p_mode = 'solo' then 40 else 8 end) then raise exception 'צריך לפחות שחקן אחד'; end if;
  if my_role() = 'player' and not exists (select 1 from jsonb_array_elements(p_players) x where (x->>'user')::uuid = me) then
    raise exception 'גם יוצר המאץ׳ צריך לשחק';
  end if;
  if p_mode <> 'solo' and exists (select 1 from jsonb_array_elements(p_players) x group by coalesce(x->>'table','1'), x->>'seat' having count(*) > 1 or x->>'seat' is null) then
    raise exception 'כל שחקן צריך כיסא משלו';
  end if;
  insert into matches (created_by, title, mode, scoring, bidding, n_boards, deadline)
    values (me, trim(p_title), p_mode, p_scoring, p_bidding, p_boards, p_deadline) returning id into m;
  insert into match_players (match_id, user_id, table_no, seat, status)
    select m, (x->>'user')::uuid, case when p_mode = 'solo' then 1 else coalesce((x->>'table')::int, 1) end,
           case when p_mode = 'solo' then null else x->>'seat' end,
           case when (x->>'user')::uuid = me then 'accepted' else 'invited' end
    from jsonb_array_elements(p_players) x;
  -- Random boards none of them has had; only when those run out, the ones they had least.
  insert into match_boards (match_id, n, board_id)
    with had as (
      select mb.board_id, count(*) times from match_boards mb join match_players mp on mp.match_id = mb.match_id
       where mp.status <> 'declined' and mp.user_id in (select (x->>'user')::uuid from jsonb_array_elements(p_players) x)
       group by mb.board_id)
    select m, row_number() over (), id from (
      select b.id from boards b join board_results r on r.board_id = b.id left join had on had.board_id = b.id
      where r.tables >= 20 and (p_bidding = 'full' or jsonb_array_length(b.auction) > 0)
      order by coalesce(had.times, 0), random() limit p_boards) q;
  get diagnostics k = row_count;
  if k < p_boards then raise exception 'אין מספיק בורדים'; end if;
  update matches set started_at = now()
   where id = m and (p_mode = 'solo' or not exists (select 1 from match_players where match_id = m and status = 'invited'));
  return m;
end $$;

create or replace function public.answer_match(p_match uuid, p_ok boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  update match_players set status = case when p_ok then 'accepted' else 'declined' end
   where match_id = p_match and user_id = auth.uid() and status = 'invited';
  if not found then raise exception 'ההזמנה כבר לא פתוחה'; end if;
  update matches set started_at = now()
   where id = p_match and started_at is null and not exists (select 1 from match_players where match_id = p_match and status = 'invited');
end $$;

-- Start without those who haven't answered: bots take their seats.
create or replace function public.start_match(p_match uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from matches where id = p_match and created_by = auth.uid() and started_at is null) then raise exception 'אי אפשר להתחיל את המאץ׳'; end if;
  if not exists (select 1 from match_players where match_id = p_match and status = 'accepted') then raise exception 'אף אחד עוד לא אישר'; end if;
  update match_players set status = 'declined' where match_id = p_match and status = 'invited';
  update matches set started_at = now() where id = p_match;
end $$;

create or replace function public.delete_match(p_match uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from matches where id = p_match and (created_by = auth.uid() or is_admin())) then raise exception 'רק יוצר המאץ׳ יכול למחוק'; end if;
  if exists (select 1 from match_tables where match_id = p_match and status = 'done') then raise exception 'כבר שוחקו בורדים – התוצאות נשמרות'; end if;
  delete from matches where id = p_match;
end $$;

-- My table for board n (made on first use). Boards are played in order.
create or replace function public.open_table(p_match uuid, p_n int) returns uuid
language plpgsql security definer set search_path = public as $$
declare m matches; mp match_players; own uuid; id_ uuid; b boards; s jsonb; c text[] := '{}'; k text; d text; st text := 'bidding'; tu text;
begin
  select * into m from matches where id = p_match;
  select * into mp from match_players where match_id = p_match and user_id = auth.uid() and status = 'accepted';
  if mp.user_id is null then raise exception 'צריך לאשר את ההזמנה קודם'; end if;
  if m.started_at is null then raise exception 'המאץ׳ עוד לא התחיל'; end if;
  own := case when m.mode = 'solo' then auth.uid() end;
  select id into id_ from match_tables where match_id = p_match and n = p_n and table_no = mp.table_no and owner is not distinct from own;
  if id_ is not null then return id_; end if;
  if p_n > 1 and not exists (select 1 from match_tables where match_id = p_match and n = p_n - 1 and table_no = mp.table_no
                              and owner is not distinct from own and status = 'done') then raise exception 'קודם מסיימים את הבורד הקודם'; end if;
  if m.deadline < (now() at time zone 'Asia/Jerusalem')::date then raise exception 'המועד האחרון למאץ׳ עבר'; end if;
  select bb.* into b from match_boards mb join boards bb on bb.id = mb.board_id where mb.match_id = p_match and mb.n = p_n;
  if b.id is null then raise exception 'אין בורד כזה'; end if;
  if m.mode = 'solo' then s := jsonb_build_object('N', null, 'E', null, 'S', auth.uid(), 'W', null);
  else select jsonb_object_agg(q, (select user_id from match_players where match_id = p_match and table_no = mp.table_no and seat = q and status = 'accepted'))
         into s from unnest(array['N','E','S','W']) q;
  end if;
  tu := b.dealer;
  if m.bidding = 'contract' then
    select array_agg(x) into c from jsonb_array_elements_text(b.auction) x;
    c := c || array['P','P','P']; st := 'play'; k := b.contract; d := b.declarer; tu := br_seat(d, 1);
  end if;
  insert into match_tables (match_id, n, table_no, owner, seats, calls, status, contract, declarer, turn)
    values (p_match, p_n, mp.table_no, own, s, c, st, k, d, tu)
    on conflict do nothing returning id into id_;
  if id_ is null then
    select id into id_ from match_tables where match_id = p_match and n = p_n and table_no = mp.table_no and owner is not distinct from own;
  end if;
  return id_;
end $$;

-- ---------- looking ---------------------------------------------------

-- Did I finish board n of this match? Then its results are open to me.
create or replace function public.match_seen(p_match uuid, p_n int) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from match_tables where match_id = p_match and n = p_n and status = 'done' and seats @? format('$.* ? (@ == "%s")', auth.uid())::jsonpath)
$$;

create or replace function public.table_state(p_table uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t match_tables; m matches; b boards; me text; acc text; see text[]; bots text[]; all_ boolean; res jsonb; ours int; al jsonb;
begin
  select * into t from match_tables where id = p_table;
  acc := match_access(t.match_id); me := br_my_seat(t);
  if acc is null or (me is null and acc = 'player' and not (t.status = 'done' and match_seen(t.match_id, t.n))) then raise exception 'אין גישה לשולחן הזה'; end if;
  select * into m from matches where id = t.match_id;
  select bb.* into b from match_boards mb join boards bb on bb.id = mb.board_id where mb.match_id = t.match_id and mb.n = t.n;
  all_ := t.status = 'done' or me is null;
  see := case when all_ then array['N','E','S','W'] else array[me] end;
  if not all_ and t.status = 'play' and cardinality(t.cards) > 0 then see := see || br_seat(t.declarer, 2); end if;
  if not all_ then select array_agg(s) into bots from unnest(array['N','E','S','W']) s where br_is_bot(t, s) and s <> me; end if;
  -- An alert is for the opponents (and whoever made it): partner doesn't see it.
  select coalesce(jsonb_object_agg(key, value), '{}') into al from jsonb_each(t.alerts)
   where all_ or not br_same(br_seat(b.dealer, key::int), me) or br_seat(b.dealer, key::int) = me;
  if t.status = 'done' then
    select jsonb_agg(jsonb_build_array(f.contract, f.declarer, f.tricks, f.score, f.times)), sum(f.times) filter (where f.ours) into res, ours from br_field(t.id) f;
  end if;
  return jsonb_build_object(
    'id', t.id, 'match', t.match_id, 'title', m.title, 'mode', m.mode, 'scoring', m.scoring, 'bidding', m.bidding, 'boards', m.n_boards,
    'n', t.n, 'v', t.v, 'me', me, 'dealer', b.dealer, 'vul', b.vul, 'status', t.status, 'turn', t.turn,
    'calls', to_jsonb(t.calls), 'alerts', al, 'cards', to_jsonb(t.cards), 'contract', t.contract, 'declarer', t.declarer,
    'tricks', t.tricks, 'score', t.score, 'imps', t.imps, 'mp', t.mp, 'claimed', t.claimed, 'claim', t.claim, 'undo', t.undo,
    'idle', extract(epoch from now() - t.turn_at)::int, 'covered', to_jsonb(t.covered),
    'players', (select jsonb_object_agg(s, case when t.seats->>s is not null then jsonb_build_object('id', t.seats->>s, 'name', match_name((t.seats->>s)::uuid)) end) from unnest(array['N','E','S','W']) s),
    'hands', (select jsonb_object_agg(s, b.hands->s) from unnest(see) s),
    'bots', (select jsonb_object_agg(s, b.hands->s) from unnest(bots) s),
    'field', res, 'field_ours', coalesce(ours, 0), 'event', case when t.status = 'done' then b.event end, 'played_on', case when t.status = 'done' then b.played_on end);
end $$;

create or replace function public.match_state(p_match uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare m matches; acc text := match_access(p_match);
begin
  if acc is null then raise exception 'אין גישה למאץ׳ הזה'; end if;
  select * into m from matches where id = p_match;
  return to_jsonb(m) || jsonb_build_object('access', acc, 'creator', match_name(m.created_by), 'mine', m.created_by = auth.uid(),
    'players', (select jsonb_agg(jsonb_build_object('id', user_id, 'name', match_name(user_id), 'table', table_no, 'seat', seat, 'status', status) order by table_no, seat, match_name(user_id))
                from match_players where match_id = p_match),
    'tables', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'n', t.n, 'table', t.table_no, 'owner', t.owner, 'seats', t.seats, 'status', t.status, 'mine', br_my_seat(t),
                 'turn', case when t.status <> 'done' and t.seats @? format('$.* ? (@ == "%s")', auth.uid())::jsonpath then br_controller(t) end)
                 || case when t.status = 'done' and (acc = 'watch' or match_seen(p_match, t.n)) then
                    jsonb_build_object('contract', t.contract, 'declarer', t.declarer, 'tricks', t.tricks, 'score', t.score, 'imps', t.imps, 'mp', t.mp) else '{}' end
                 order by t.n, t.table_no), '[]') from match_tables t where t.match_id = p_match));
end $$;

create or replace function public.my_matches() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'title', m.title, 'mode', m.mode, 'scoring', m.scoring, 'bidding', m.bidding, 'n_boards', m.n_boards,
      'deadline', m.deadline, 'started_at', m.started_at, 'created_at', m.created_at, 'creator', match_name(m.created_by), 'mine', m.created_by = auth.uid(),
      'access', a.acc, 'my_status', (select status from match_players where match_id = m.id and user_id = auth.uid()),
      'players', (select jsonb_agg(jsonb_build_object('id', user_id, 'name', match_name(user_id), 'status', status, 'seat', seat, 'table', table_no)) from match_players where match_id = m.id),
      'done', (select count(*) from match_tables t where t.match_id = m.id and t.status = 'done' and (a.acc = 'watch' or br_my_seat(t) is not null)),
      'my_turn', exists (select 1 from match_tables t where t.match_id = m.id and t.status <> 'done' and br_my_seat(t) = br_controller(t)),
      'imps', (select sum(case when br_my_seat(t) in ('N','S') then t.imps else -t.imps end) from match_tables t where t.match_id = m.id and t.status = 'done' and br_my_seat(t) is not null),
      'mp', (select avg(case when br_my_seat(t) in ('N','S') then t.mp else 100 - t.mp end) from match_tables t where t.match_id = m.id and t.status = 'done' and br_my_seat(t) is not null)
    ) order by m.created_at desc), '[]')
  from matches m cross join lateral (select match_access(m.id) acc) a where a.acc is not null
$$;

-- Every board someone finished, seen from their side. For themselves, their coach and admins.
create or replace function public.match_stats(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not (p_user = auth.uid() or is_admin() or is_my_player(p_user)) then raise exception 'אין גישה לנתונים של השחקן הזה'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('table', t.id, 'match', m.id, 'title', m.title, 'mode', m.mode, 'n', t.n, 'at', t.done_at, 'seat', s.key,
      'role', case when t.contract = '' then 'pass' when t.declarer = s.key then 'declarer' when br_same(t.declarer, s.key) then 'dummy' else 'defender' end,
      'contract', t.contract, 'declarer', t.declarer, 'tricks', t.tricks,
      'imps', case when s.key in ('N','S') then t.imps else -t.imps end, 'mp', case when s.key in ('N','S') then t.mp else 100 - t.mp end,
      'partner', case when t.seats->>br_seat(s.key,2) is not null then match_name((t.seats->>br_seat(s.key,2))::uuid) end) order by t.done_at), '[]')
    from match_tables t join matches m on m.id = t.match_id cross join lateral jsonb_each_text(t.seats) s
    where t.status = 'done' and s.value = p_user::text);
end $$;

create or replace function public.match_leaders() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by (x->>'imps')::numeric desc), '[]') from (
    select jsonb_build_object('id', s.value, 'name', match_name(s.value::uuid), 'boards', count(*),
      'imps', round(avg(case when s.key in ('N','S') then t.imps else -t.imps end), 2),
      'mp', round(avg(case when s.key in ('N','S') then t.mp else 100 - t.mp end), 1)) x
    from match_tables t cross join lateral jsonb_each_text(t.seats) s
    where auth.uid() is not null and t.status = 'done' and s.value is not null group by s.value having count(*) >= 4) q
$$;

-- ---------- match chat ------------------------------------------------

drop policy if exists mm_select on public.match_messages;
create policy mm_select on public.match_messages for select to authenticated using (public.match_access(match_id) is not null);
grant select on public.match_messages to authenticated;

-- A coach looking on sees every hand, so they may write only when no board is under way.
create or replace function public.send_match_message(p_match uuid, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare acc text := match_access(p_match);
begin
  if acc is null then raise exception 'אין גישה למאץ׳ הזה'; end if;
  if acc = 'watch' and exists (select 1 from match_tables where match_id = p_match and status <> 'done') then
    raise exception 'מאמן יכול לכתוב רק אחרי שהבורד מסתיים';
  end if;
  insert into match_messages (match_id, sender_id, body) values (p_match, auth.uid(), trim(p_body));
end $$;

do $$ begin
  alter publication supabase_realtime add table public.match_messages;
exception when duplicate_object then null;
end $$;

-- Only the functions the app calls are open, and only to signed-in users.
do $$
declare f regprocedure; app constant text[] := array['table_call','table_play','table_claim','table_undo','table_answer','table_cover','table_back',
  'create_match','answer_match','start_match','delete_match','open_table','table_state','match_state','my_matches','match_stats','match_leaders','send_match_message'];
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
           where ns.nspname = 'public' and (p.proname like 'br\_%' or p.proname in ('match_name','match_seen','match_access') or p.proname = any(app)) loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
           where ns.nspname = 'public' and (p.proname = any(app) or p.proname = 'match_access') loop
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- Boards finished before this version: score them against the grown field.
do $$ begin
  perform br_rescore(board_id) from (select distinct mb.board_id from match_boards mb join match_tables t on t.match_id = mb.match_id and t.n = mb.n where t.status = 'done') q;
end $$;
