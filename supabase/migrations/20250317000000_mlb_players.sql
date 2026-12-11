-- MLB and minor league players: bio, birthplace and headshot.
--
-- Loaded by scripts/load-players.mjs, which connects to Postgres directly.
-- Clients can only read: there are no insert/update/delete policies or grants
-- for anon or authenticated, so only the service role / table owner can write.
--
-- id is the MLB Stats API (MLBAM) person id. Age is not stored. It is
-- computed from birth_date in the mlb_player_table view so it never goes stale.
create table if not exists public.mlb_players (
  id                   integer primary key,   -- MLB Stats API person id
  first_name           text not null,
  last_name            text not null,
  position             text,                  -- e.g. P, SS, OF, C
  bats                 text check (bats in ('L', 'R', 'S')),
  throws               text check (throws in ('L', 'R', 'S')),
  birth_date           date,
  birth_city           text,
  birth_state_province text,                  -- null for most players born outside the US and Canada
  birth_country        text,
  height               text,                  -- e.g. 6' 4"
  weight               integer,
  active               boolean not null,
  mlb_debut_date       date,
  current_team         text,                  -- 'Inactive' / 'FA' for players with no team
  current_org          text,
  status               text,
  last_season_seen     integer,
  last_level_seen      text,                  -- Rookie, Single-A, High-A, AA, AAA, MLB
  headshot_url         text,
  updated_at           timestamptz not null default now()
);

create index if not exists mlb_players_name_idx
  on public.mlb_players (lower(last_name), lower(first_name));
create index if not exists mlb_players_current_org_idx on public.mlb_players (current_org);
create index if not exists mlb_players_active_idx on public.mlb_players (active);

alter table public.mlb_players enable row level security;

drop policy if exists mlb_players_select on public.mlb_players;
create policy mlb_players_select on public.mlb_players
  for select to authenticated using (true);

revoke all on public.mlb_players from public, anon;
grant select on public.mlb_players to authenticated;
grant all on public.mlb_players to service_role;

-- One row per player with age computed on read.
create or replace view public.mlb_player_table
with (security_invoker = true) as
select
  p.*,
  case when p.birth_date is null then null
       else extract(year from age(current_date, p.birth_date))::int end as age
from public.mlb_players p;

revoke all on public.mlb_player_table from public, anon;
grant select on public.mlb_player_table to authenticated;
grant all on public.mlb_player_table to service_role;
