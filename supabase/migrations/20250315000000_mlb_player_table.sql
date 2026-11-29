-- Flat, one-row-per-player view behind the Players table.
--
-- The stats live in a jsonb column, which PostgREST cannot sort or filter
-- numerically. This view pulls the headline hitting and pitching stats out as
-- real numeric columns so the client can sort and filter on any column.
--
-- Stats shown are each player's latest season, at the highest level he played
-- at that season (lowest sport id).

-- jsonb stats are text such as '.331', '53' or '-.--'. Anything that is not a
-- plain number becomes null instead of raising an error.
create or replace function public.mlb_stat_num(v text)
returns numeric
language sql immutable parallel safe
as $$
  select case when v ~ '^-?[0-9]*\.?[0-9]+$' then v::numeric end
$$;

create or replace view public.mlb_player_table
with (security_invoker = true) as
with hit as (
  select distinct on (player_id) player_id, season, sport_id, stats
  from public.mlb_player_season_stats
  where stat_group = 'hitting'
  order by player_id, season desc, sport_id asc
),
pit as (
  select distinct on (player_id) player_id, season, sport_id, stats
  from public.mlb_player_season_stats
  where stat_group = 'pitching'
  order by player_id, season desc, sport_id asc
)
select
  p.id,
  p.full_name,
  p.first_name,
  p.last_name,
  p.jersey_number,
  p.birth_date,
  case when p.birth_date is null then null
       else extract(year from age(current_date, p.birth_date))::int end as age,
  p.height,
  p.weight,
  p.bats,
  p.throws,
  p.primary_position as position,
  p.active,
  t.id as team_id,
  t.name as team_name,
  t.abbreviation as team_abbr,
  t.sport_id,
  o.id as org_id,
  o.name as org_name,

  h.season as hit_season,
  h.sport_id as hit_sport_id,
  public.mlb_stat_num(h.stats ->> 'gamesPlayed') as hit_g,
  public.mlb_stat_num(h.stats ->> 'plateAppearances') as hit_pa,
  public.mlb_stat_num(h.stats ->> 'atBats') as hit_ab,
  public.mlb_stat_num(h.stats ->> 'runs') as hit_r,
  public.mlb_stat_num(h.stats ->> 'hits') as hit_h,
  public.mlb_stat_num(h.stats ->> 'doubles') as hit_2b,
  public.mlb_stat_num(h.stats ->> 'triples') as hit_3b,
  public.mlb_stat_num(h.stats ->> 'homeRuns') as hit_hr,
  public.mlb_stat_num(h.stats ->> 'rbi') as hit_rbi,
  public.mlb_stat_num(h.stats ->> 'baseOnBalls') as hit_bb,
  public.mlb_stat_num(h.stats ->> 'strikeOuts') as hit_so,
  public.mlb_stat_num(h.stats ->> 'stolenBases') as hit_sb,
  public.mlb_stat_num(h.stats ->> 'caughtStealing') as hit_cs,
  public.mlb_stat_num(h.stats ->> 'avg') as hit_avg,
  public.mlb_stat_num(h.stats ->> 'obp') as hit_obp,
  public.mlb_stat_num(h.stats ->> 'slg') as hit_slg,
  public.mlb_stat_num(h.stats ->> 'ops') as hit_ops,

  s.season as pit_season,
  s.sport_id as pit_sport_id,
  public.mlb_stat_num(s.stats ->> 'gamesPlayed') as pit_g,
  public.mlb_stat_num(s.stats ->> 'gamesStarted') as pit_gs,
  public.mlb_stat_num(s.stats ->> 'wins') as pit_w,
  public.mlb_stat_num(s.stats ->> 'losses') as pit_l,
  public.mlb_stat_num(s.stats ->> 'saves') as pit_sv,
  public.mlb_stat_num(s.stats ->> 'holds') as pit_hld,
  public.mlb_stat_num(s.stats ->> 'inningsPitched') as pit_ip,
  public.mlb_stat_num(s.stats ->> 'strikeOuts') as pit_so,
  public.mlb_stat_num(s.stats ->> 'baseOnBalls') as pit_bb,
  public.mlb_stat_num(s.stats ->> 'hits') as pit_h,
  public.mlb_stat_num(s.stats ->> 'earnedRuns') as pit_er,
  public.mlb_stat_num(s.stats ->> 'homeRuns') as pit_hr,
  public.mlb_stat_num(s.stats ->> 'era') as pit_era,
  public.mlb_stat_num(s.stats ->> 'whip') as pit_whip
from public.mlb_players p
left join public.mlb_teams t on t.id = p.team_id
left join public.mlb_teams o on o.id = t.parent_org_id
left join hit h on h.player_id = p.id
left join pit s on s.player_id = p.id;

revoke all on public.mlb_player_table from public, anon;
grant select on public.mlb_player_table to authenticated;
grant all on public.mlb_player_table to service_role;
