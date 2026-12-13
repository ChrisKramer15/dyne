-- MLB and minor league teams, players and per-level season statistics.
--
-- Loaded by scripts/load-mlb-players.ts (npm run load:players) with the service
-- role key. Clients can only read: there are no insert/update/delete policies
-- or grants for anon or authenticated, so only the service role can write.
--
-- Replaces the player tables dropped by 20250319000000_drop_player_data.sql.
-- This migration only creates new tables, so it needs no backup step.
--
-- ids are MLB Stats API ids. Teams are written before players, and players
-- before statistics, because of the foreign keys.

create table if not exists public.mlb_teams (
  id            integer primary key,            -- MLB Stats API team id
  sport_id      integer not null,               -- level: 1, 11, 12, 13, 14, 16
  name          text not null,
  abbreviation  text,
  league_name   text,
  division_name text,
  parent_org_id integer references public.mlb_teams (id),
  updated_at    timestamptz not null default now()
);

create table if not exists public.mlb_players (
  id                    integer primary key,    -- MLB Stats API person id
  full_name             text not null,
  first_name            text,
  last_name             text,
  jersey_number         text,
  birth_date            date,
  birth_city            text,
  birth_state           text,
  birth_country         text,
  height                text,                   -- e.g. 6' 4"
  weight                integer,
  bats                  text,
  throws                text,
  primary_position_code text,
  primary_position      text,
  mlb_debut_date        date,
  draft_year            integer,
  team_id               integer references public.mlb_teams (id),  -- null when not at an affiliated level
  source_active         boolean,                -- raw API flag, informational only
  status                text not null check (status in ('signed', 'free_agent', 'unaffiliated')),
  is_active             boolean not null,       -- derived, not the API flag
  last_game_season      integer,
  reference_season      integer,
  status_reason         text,
  status_updated_at     timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create table if not exists public.mlb_player_season_stats (
  player_id   integer not null references public.mlb_players (id) on delete cascade,
  season      integer not null,
  sport_id    integer not null check (sport_id in (1, 11, 12, 13, 14, 16)),
  stat_group  text not null check (stat_group in ('hitting', 'pitching')),
  team_id     integer references public.mlb_teams (id),
  stats       jsonb not null,                   -- raw API stat object, unaltered
  team_splits jsonb,                            -- per-team rows when the player changed teams in the level and season
  updated_at  timestamptz not null default now(),
  primary key (player_id, season, sport_id, stat_group)
);

create index if not exists mlb_teams_parent_org_idx on public.mlb_teams (parent_org_id);
create index if not exists mlb_players_active_status_idx on public.mlb_players (is_active, status);
create index if not exists mlb_players_team_idx on public.mlb_players (team_id);
create index if not exists mlb_players_name_idx on public.mlb_players (lower(full_name));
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

revoke all on public.mlb_teams from public, anon;
revoke all on public.mlb_players from public, anon;
revoke all on public.mlb_player_season_stats from public, anon;

grant select on public.mlb_teams to authenticated;
grant select on public.mlb_players to authenticated;
grant select on public.mlb_player_season_stats to authenticated;

grant all on public.mlb_teams to service_role;
grant all on public.mlb_players to service_role;
grant all on public.mlb_player_season_stats to service_role;
