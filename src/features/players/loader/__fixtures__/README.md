# Recorded API fixtures

Recorded on 2026-12-13 from live `https://statsapi.mlb.com` calls (one call at a time, 0.25 to 0.4 s apart). Each file is the raw JSON body, except the sample files noted below, which keep the API wrapper but hold only a few selected entries. Tests must read these files and never call the live API.

Per-level files use `sportId` 1 MLB, 11 Triple-A, 12 Double-A, 13 High-A, 14 Single-A, 16 Rookie. Empty `splits` responses are kept on purpose (Skenes hitting at every level, Abad hitting, Skenes pitching at High-A, Guerra pitching at MLB).

Notes:
- Guerra is Daniel Guerra (806413), a pitcher with 2026 lines at sportIds 11, 12, 13, 14 and 16. His MLB response is empty.
- Abad is Dailoui Abad (699060). His 2022 Dominican Summer League pitching has two team rows (DSL LAD Mega, DSL LAD Bautista) and one row with no team (combined).
- In the 2019 roster entry, `currentTeam` is a Pittsburgh Pirates value, while the people record for the same player has the winter league team Aguilas Cibaenas as `currentTeam`. Use both files together to test winter league handling.
- Sample files were trimmed with a script (selection only, no values edited).

| File | Player or content | URL |
|---|---|---|
| `trout-default-hitting.json` | Mike Trout (545361) | `/api/v1/people/545361/stats?stats=yearByYear&group=hitting` |
| `trout-hitting-sport1.json` | Mike Trout (545361) | `/api/v1/people/545361/stats?stats=yearByYear&group=hitting&sportId=1` |
| `trout-hitting-sport11.json` | Mike Trout (545361) | `/api/v1/people/545361/stats?stats=yearByYear&group=hitting&sportId=11` |
| `trout-hitting-sport12.json` | Mike Trout (545361) | `/api/v1/people/545361/stats?stats=yearByYear&group=hitting&sportId=12` |
| `trout-hitting-sport13.json` | Mike Trout (545361) | `/api/v1/people/545361/stats?stats=yearByYear&group=hitting&sportId=13` |
| `trout-hitting-sport14.json` | Mike Trout (545361) | `/api/v1/people/545361/stats?stats=yearByYear&group=hitting&sportId=14` |
| `trout-hitting-sport16.json` | Mike Trout (545361) | `/api/v1/people/545361/stats?stats=yearByYear&group=hitting&sportId=16` |
| `skenes-hitting-sport1.json` | Paul Skenes (694973) | `/api/v1/people/694973/stats?stats=yearByYear&group=hitting&sportId=1` |
| `skenes-hitting-sport11.json` | Paul Skenes (694973) | `/api/v1/people/694973/stats?stats=yearByYear&group=hitting&sportId=11` |
| `skenes-hitting-sport12.json` | Paul Skenes (694973) | `/api/v1/people/694973/stats?stats=yearByYear&group=hitting&sportId=12` |
| `skenes-hitting-sport13.json` | Paul Skenes (694973) | `/api/v1/people/694973/stats?stats=yearByYear&group=hitting&sportId=13` |
| `skenes-hitting-sport14.json` | Paul Skenes (694973) | `/api/v1/people/694973/stats?stats=yearByYear&group=hitting&sportId=14` |
| `skenes-hitting-sport16.json` | Paul Skenes (694973) | `/api/v1/people/694973/stats?stats=yearByYear&group=hitting&sportId=16` |
| `skenes-pitching-sport1.json` | Paul Skenes (694973) | `/api/v1/people/694973/stats?stats=yearByYear&group=pitching&sportId=1` |
| `skenes-pitching-sport11.json` | Paul Skenes (694973) | `/api/v1/people/694973/stats?stats=yearByYear&group=pitching&sportId=11` |
| `skenes-pitching-sport12.json` | Paul Skenes (694973) | `/api/v1/people/694973/stats?stats=yearByYear&group=pitching&sportId=12` |
| `skenes-pitching-sport13.json` | Paul Skenes (694973) | `/api/v1/people/694973/stats?stats=yearByYear&group=pitching&sportId=13` |
| `skenes-pitching-sport14.json` | Paul Skenes (694973) | `/api/v1/people/694973/stats?stats=yearByYear&group=pitching&sportId=14` |
| `skenes-pitching-sport16.json` | Paul Skenes (694973) | `/api/v1/people/694973/stats?stats=yearByYear&group=pitching&sportId=16` |
| `abad-pitching-sport16.json` | Dailoui Abad (699060) | `/api/v1/people/699060/stats?stats=yearByYear&group=pitching&sportId=16` |
| `abad-hitting-sport16.json` | Dailoui Abad (699060) | `/api/v1/people/699060/stats?stats=yearByYear&group=hitting&sportId=16` |
| `guerra-pitching-sport1.json` | Daniel Guerra (806413) | `/api/v1/people/806413/stats?stats=yearByYear&group=pitching&sportId=1` |
| `guerra-pitching-sport11.json` | Daniel Guerra (806413) | `/api/v1/people/806413/stats?stats=yearByYear&group=pitching&sportId=11` |
| `guerra-pitching-sport12.json` | Daniel Guerra (806413) | `/api/v1/people/806413/stats?stats=yearByYear&group=pitching&sportId=12` |
| `guerra-pitching-sport13.json` | Daniel Guerra (806413) | `/api/v1/people/806413/stats?stats=yearByYear&group=pitching&sportId=13` |
| `guerra-pitching-sport14.json` | Daniel Guerra (806413) | `/api/v1/people/806413/stats?stats=yearByYear&group=pitching&sportId=14` |
| `guerra-pitching-sport16.json` | Daniel Guerra (806413) | `/api/v1/people/806413/stats?stats=yearByYear&group=pitching&sportId=16` |
| `ohtani-hitting-sport1.json` | Shohei Ohtani (660271) | `/api/v1/people/660271/stats?stats=yearByYear&group=hitting&sportId=1` |
| `ohtani-pitching-sport1.json` | Shohei Ohtani (660271) | `/api/v1/people/660271/stats?stats=yearByYear&group=pitching&sportId=1` |
| `bumgarner-hitting-sport1.json` | Madison Bumgarner (518516) | `/api/v1/people/518516/stats?stats=yearByYear&group=hitting&sportId=1` |
| `free-agents-2025-sample.json` | 3 entries with `dateSigned` and 3 without (first of each in the list, 635 total) | `/api/v1/people/freeAgents?season=2025` |
| `transactions-2025-11-sample.json` | 3 each of `DFA`, `REL`, `SFA`, `RET` (first with a `person`) | `/api/v1/transactions?startDate=2025-11-01&endDate=2025-11-30` |
| `roster-2019-sport1-winter-current-team.json` | Dario Agrazal (642607), 2019 MLB roster entry, `active: true` | `/api/v1/sports/1/players?season=2019&hydrate=currentTeam` |
| `people-winter-current-team.json` | Dario Agrazal (642607), person record whose `currentTeam` is a winter league team | `/api/v1/people?personIds=642607&hydrate=currentTeam` |
| `team-winter-league.json` | Aguilas Cibaenas (667), `sport.id` 17 | `/api/v1/teams/667` |
| `alcala-pitching-sport1.json` | Jorge Alcala (660896), 2025 has three team rows (MIN, BOS, STL) then the combined row | `/api/v1/people/660896/stats?stats=yearByYear&group=pitching&sportId=1` |
| `herget-pitching-sport1.json` | Kevin Herget (643361), 2025 team rows are 144 then 121 although 121 was also his first team (returned to it) | `/api/v1/people/643361/stats?stats=yearByYear&group=pitching&sportId=1` |
| `bruihl-hitting-sport1.json` | Justin Bruihl (677865), pitcher, 2021 hitting row with `plateAppearances` 1 and `atBats` 0 | `/api/v1/people/677865/stats?stats=yearByYear&group=hitting&sportId=1` |
| `barnes-hitting-sport1.json` | Jacob Barnes (606930), pitcher, 2017 hitting row with 1 walk, `atBats` 0, `obp` "1.000" | `/api/v1/people/606930/stats?stats=yearByYear&group=hitting&sportId=1` |
| `seasons-sport1-2026.json` | MLB 2026 season dates (`seasonEndDate` 2026-10-28) | `/api/v1/seasons?sportId=1&season=2026` |
| `roster-2026-sport1-no-stats-sample.json` | 3 entries from the 2026 MLB roster list whose owners have no 2026 stats at any affiliated level. `currentTeam` holds only `id` and `link` | `/api/v1/sports/1/players?season=2026&hydrate=currentTeam` |
| `released-players-current-team.json` | Tommy Kahnle (592454, released in season, 2026-08-01) and James Colyer (838802, released 2026-03-10, never on a 2026 roster list). Each entry has the person record with `currentTeam`, the `REL` transaction and later transactions (none) | `/api/v1/people?personIds=...&hydrate=currentTeam`, `/api/v1/transactions?startDate=...` |

## Live feed (task 14.1)

| File | Content | URL |
|---|---|---|
| `game-feed-live-final-851467.json` | Final winter league game 851467 (Tigres del Licey at Leones del Escogido, 2026-12-12), recorded 2026-12-13. 300 pitches, all with `pitchData.startSpeed`. `metaData.timeStamp` is `20261213_002824`, equal to the last play's `about.endTime` (`2026-12-13T00:28:24.560Z`), which confirms the timestamp is UTC. Trimmed by deleting `liveData.boxscore`, `liveData.leaders`, `liveData.plays.playsByInning`, `gameData.players` and the hot/cold zone arrays. No values edited | `/api/v1.1/game/851467/feed/live` |

Added by task 1.2 on 2026-12-13. Same polite rate (0.3 s apart).
