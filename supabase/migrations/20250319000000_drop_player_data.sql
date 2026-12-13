-- Remove all player data. The Players page is now blank.
-- WARNING: permanently deletes every row in mlb_players.
-- Dropping a table also drops its indexes, RLS policies and grants.
-- Views go first because they depend on the table. The stats and teams tables
-- and mlb_stat_num are leftovers from an earlier draft (already dropped by
-- 20250316000000), so the if exists clauses make those no-ops.

drop view if exists public.mlb_player_orgs;
drop view if exists public.mlb_player_teams;
drop view if exists public.mlb_player_table;
drop function if exists public.mlb_stat_num(text);
drop table if exists public.mlb_player_season_stats;
drop table if exists public.mlb_players;
drop table if exists public.mlb_teams;
