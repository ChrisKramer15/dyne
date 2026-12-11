-- Distinct organizations, for the organization filter on the players page.
-- PostgREST cannot select distinct values, and the table has ~16k rows.
-- Includes 'Inactive' and 'FA', which are values of current_org too.
create or replace view public.mlb_player_orgs
with (security_invoker = true) as
select distinct current_org as org
from public.mlb_players
where current_org is not null;

revoke all on public.mlb_player_orgs from public, anon;
grant select on public.mlb_player_orgs to authenticated;
grant all on public.mlb_player_orgs to service_role;

-- Replaces an earlier draft of this filter that listed teams.
drop view if exists public.mlb_player_teams;
