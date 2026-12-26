-- Remove all player data again. The Players page is blank and the design starts over.
-- WARNING: permanently deletes every row in mlb_players, mlb_player_season_stats and mlb_teams.
-- Dropping a table also drops its indexes, RLS policies and grants.
-- Nothing else references these tables.
drop table if exists public.mlb_player_season_stats;
drop table if exists public.mlb_players;
drop table if exists public.mlb_teams;
