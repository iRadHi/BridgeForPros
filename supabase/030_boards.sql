-- Library of real tournament boards for matches, with the results of every table that played them.
-- Loaded from C:\dev\Bridge\boards-data\boards.csv. Players can't read either table yet: the matches
-- screen will hand out boards, and a board's results only once the player has finished it.
create table if not exists public.boards (
  id        int primary key,
  hands     jsonb not null,             -- {"N":["AKQ","JT9","876","5432"],…} ♠♥♦♣
  dealer    text not null check (dealer in ('N','E','S','W')),
  vul       text not null check (vul in ('none','ns','ew','all')),
  contract  text not null,              -- the most common one at the tables
  declarer  text not null check (declarer in ('N','E','S','W')),
  auction   jsonb not null default '[]', -- an auction that led to it; [] = unknown
  event     text not null default '',
  played_on date
);
create table if not exists public.board_results (
  board_id int primary key references public.boards(id) on delete cascade,
  tables   int not null,
  results  jsonb not null               -- [[contract, declarer, tricks, N-S score, times], …]; 'P' = passed out
);
alter table public.boards enable row level security;
alter table public.board_results enable row level security;
revoke all on public.boards, public.board_results from anon, authenticated;
grant all on public.boards, public.board_results to service_role;
