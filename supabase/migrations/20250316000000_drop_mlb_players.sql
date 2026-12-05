-- Remove all player data. The Players page is being rebuilt from scratch.
-- Drops the Players table view, its helper function, and the MLB reference tables.
-- Dependents first: view, then stats (references players and teams), players, teams.

drop view if exists public.mlb_player_table;
drop function if exists public.mlb_stat_num(text);
drop table if exists public.mlb_player_season_stats;
drop table if exists public.mlb_players;
drop table if exists public.mlb_teams;
