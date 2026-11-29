-- MLB and minor league reference data: teams, players and per-season stats.
--
-- Loaded by scripts/load-mlb-players.mjs with the service role key. Clients
-- can only read; there are no insert/update/delete policies or grants for
-- anon or authenticated, so only the service role (which bypasses RLS) can write.
--
-- Levels are identified by the MLB Stats API sport id:
--   1 MLB, 11 Triple-A, 12 Double-A, 13 High-A, 14 Single-A, 16 Rookie.

create table if not exists public.mlb_teams (
  id            integer primary key,          -- MLB Stats API team id
  sport_id      integer not null,             -- level, see above
  sport_name    text,
  name          text not null,
  abbreviation  text,
  location_name text,
  team_name     text,
  league_name   text,
  division_name text,
  -- The MLB club that owns the team. For MLB teams this is the team itself,
  -- so "everyone in an organisation" is a uniform join on parent_org_id.
  parent_org_id integer references public.mlb_teams (id),
  updated_at    timestamptz not null default now()
);

create index if not exists mlb_teams_sport_id_idx on public.mlb_teams (sport_id);
create index if not exists mlb_teams_parent_org_id_idx on public.mlb_teams (parent_org_id);

create table if not exists public.mlb_players (
  id                    integer primary key,  -- MLB Stats API person id
  full_name             text not null,
  first_name            text,
  last_name             text,
  jersey_number         text,
  birth_date            date,
  height                text,
  weight                integer,
  bats                  text,                 -- L, R or S
  throws                text,                 -- L, R or S
  primary_position_code text,
  primary_position      text,                 -- abbreviation, e.g. SS, RF, P, TWP
  team_id               integer references public.mlb_teams (id),  -- current team, any level
  active                boolean not null default true,
  mlb_debut_date        date,
  updated_at            timestamptz not null default now()
);

create index if not exists mlb_players_team_id_idx on public.mlb_players (team_id);
create index if not exists mlb_players_full_name_idx on public.mlb_players (lower(full_name));

-- One row per player, season, hitting/pitching and level, so a player who is
-- promoted mid-season has a row for each level he played at.
create table if not exists public.mlb_player_season_stats (
  player_id  integer not null references public.mlb_players (id) on delete cascade,
  season     integer not null,
  sport_id   integer not null,                -- level, see above
  stat_group text not null check (stat_group in ('hitting', 'pitching')),
  team_id    integer references public.mlb_teams (id),   -- last team at that level that season
  stats      jsonb not null,                              -- raw MLB Stats API stat object
  updated_at timestamptz not null default now(),
  primary key (player_id, season, sport_id, stat_group)
);

create index if not exists mlb_player_season_stats_season_idx
  on public.mlb_player_season_stats (season, sport_id, stat_group);

alter table public.mlb_teams enable row level security;
alter table public.mlb_players enable row level security;
alter table public.mlb_player_season_stats enable row level security;

drop policy if exists mlb_teams_select on public.mlb_teams;
create policy mlb_teams_select on public.mlb_teams
  for select to authenticated using (true);

drop policy if exists mlb_players_select on public.mlb_players;
create policy mlb_players_select on public.mlb_players
  for select to authenticated using (true);

drop policy if exists mlb_player_season_stats_select on public.mlb_player_season_stats;
create policy mlb_player_season_stats_select on public.mlb_player_season_stats
  for select to authenticated using (true);

revoke all on public.mlb_teams, public.mlb_players, public.mlb_player_season_stats
  from public, anon;
grant select on public.mlb_teams, public.mlb_players, public.mlb_player_season_stats
  to authenticated;
grant all on public.mlb_teams, public.mlb_players, public.mlb_player_season_stats
  to service_role;
