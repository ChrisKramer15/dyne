-- Distinct current teams, for the team filter on the players page.
-- PostgREST cannot select distinct values, and the table has ~16k rows.
create or replace view public.mlb_player_teams
with (security_invoker = true) as
select distinct current_team as team
from public.mlb_players
where current_team is not null;

revoke all on public.mlb_player_teams from public, anon;
grant select on public.mlb_player_teams to authenticated;
grant all on public.mlb_player_teams to service_role;
