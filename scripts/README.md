# Seed scripts

Dev/test data for the chat feature. Both scripts refuse to run against a
non-local URL unless you pass `--allow-hosted` (or set `SEED_ALLOW_HOSTED=1`).
Variables are read from the environment, and from `.env` if present. Never
commit the service role key or the database password.

| Variable | Used by | Meaning |
| --- | --- | --- |
| `SUPABASE_URL` | both | Project URL. Falls back to `VITE_SUPABASE_URL` from `.env` (hosted, so `--allow-hosted` is then required). Local: `http://127.0.0.1:54321` |
| `SUPABASE_SERVICE_ROLE_KEY` | users | Service role key (local: `supabase status`; hosted: Project Settings -> API) |
| `SEED_DATABASE_URL` | messages | Postgres connection string including the DB password. Local default: `postgresql://postgres:postgres@127.0.0.1:54322/postgres`. Hosted: Project Settings -> Database -> Connection string (session pooler, port 5432) |

## 1. Users

```
npm run seed:users -- --allow-hosted      # hosted
npm run seed:users                        # local
npm run seed:users -- --reset [--allow-hosted]   # delete the seed users
```

Creates six confirmed users, idempotently (re-runs reset the password and
username). The username goes in `user_metadata.username`; the existing
`on_auth_user_created` trigger copies it to `public.profiles`, which is what
`search_users` and the chat UI read.

Password for all: `SeedPass123!`

| Username | Email |
| --- | --- |
| `seed_alice` | `seed.alice@example.test` |
| `seed_bob` | `seed.bob@example.test` |
| `seed_carol` | `seed.carol@example.test` |
| `seed_dave` | `seed.dave@example.test` |
| `seed_erin` | `seed.erin@example.test` |
| `seed_frank` | `seed.frank@example.test` |

Sign in with either the username or the email. Search for `seed_` in the new
conversation panel.

## 2. Messages

```
npm run seed:messages -- you@example.com --allow-hosted
npm run seed:messages                      # target defaults to seed.alice@example.test
npm run seed:messages -- --reset [--allow-hosted]   # remove seed conversations only
```

Run `seed:users` first. The target email must belong to an existing user with a
profile (your own account works). Result for the target: DM with unread 1, group
"Weekend Padel" with 5 (includes a member who left, plus joined notices), group
"Match Day Crew" with 42 (includes a ~2,000-character message and a multi-line
latest message), DM with 150 (shows the 99+ cap), and a fully read DM. A DM
between `seed_dave` and `seed_erin` is added as well.

The script is rebuild-style: each run deletes conversations created by a
`seed.*@example.test` user and recreates them. Conversations created by real
users are never touched. If a real DM between the target and a seed user already
exists, that one is skipped with a warning.

### How timestamps are handled

`messages.created_at` is forced to `clock_timestamp()` by the
`messages_set_created_at` trigger, and updates to it are rejected, so the API
cannot back-date messages. The script connects to Postgres directly as the table
owner and, in a single transaction, disables only that trigger, inserts rows with
explicit timestamps, and re-enables it before commit (a failure rolls back).
All other checks still run. Read markers are set directly on
`conversation_participants.last_read_at` so the unread counts are exact.

# MLB player loader

Loads MLB and affiliated minor league players (sport ids 1, 11, 12, 13, 14, 16)
with year-by-year, per-level statistics from the unofficial MLB Stats API into
`mlb_teams`, `mlb_players` and `mlb_player_season_stats`. Apply the
`20250320000000_mlb_player_data.sql` migration first.

```
npm run load:players -- --dry-run --player 545361 --player 699060
npm run load:players -- --limit 200
npm run load:players -- --resume [--allow-hosted]
```

| Option | Meaning |
| --- | --- |
| `--dry-run` | Fetch and evaluate, write nothing, print the counts. Needs no service role key |
| `--limit N` | Process only the first N candidates |
| `--player ID` | Process only this player id (repeatable) |
| `--concurrency N` | Players processed at once and max concurrent requests (default 4) |
| `--delay-ms N` | Minimum delay between request starts (default 100) |
| `--resume` | Skip players completed by an earlier run with the same options (`.player-loader-checkpoint.json`, git-ignored) |
| `--allow-hosted` | Required to write to a non-local `SUPABASE_URL` (or `SEED_ALLOW_HOSTED=1`) |
| `--emit-sql FILE` | Write the data as a SQL script to FILE instead of Supabase. Needs no URL or key, never connects to Supabase, and ignores the checkpoint |

## Loading without a Supabase connection (SQL file)

If Supabase is unreachable from your machine (for example behind a VPN) but the
dashboard SQL editor works:

1. In the SQL editor, run `supabase/migrations/20250320000000_mlb_player_data.sql`
   (paste its contents) if the tables do not exist yet.
2. Generate the file: `npm run load:players -- --emit-sql load.sql [--limit N] [--player ID]`.
   `/load.sql` is git-ignored.
3. Paste the contents of `load.sql` into the SQL editor and run it. It is one
   transaction (`begin;` ... `commit;`) made of idempotent upserts, so it can be
   run again. It never deletes rows.

Stale players are not marked inactive in this mode, because the loader cannot read
what is already stored. Large files may exceed the editor's size limit; use
`--limit` or `--player` to split the load.

Reads `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` from the environment or
`.env`. The key is never printed. A failed player is listed in the summary and
the exit code is 1; other players are still written.

Behind a corporate proxy, Node may reject the MLB certificate. Set
`NODE_OPTIONS=--use-system-ca` (PowerShell: `$env:NODE_OPTIONS='--use-system-ca'`).

MLB's notice allows only individual, non-commercial, non-bulk use without written
authorization (https://gdx.mlb.com/components/copyright.txt). The loader prints
this at startup. Do not use the data in a commercial product without a license.

# Live game probe

Checks that the live game feed works. It polls `GET /api/v1.1/game/{gamePk}/feed/live`
and records what comes back. It is read-only: it never writes to Supabase and needs
no `.env` values.

```
npm run probe:live                                   # find a live winter league game (sportId 17) today
npm run probe:live -- --sport 17 --date 2026-12-13 --interval 10 --timeout 120
npm run probe:live -- --game-pk 851467 --timeout 1   # watch a specific game, for example a Final one
```

| Option | Meaning |
| --- | --- |
| `--sport ID` | sportId searched for `abstractGameState = Live` (default 17) |
| `--date YYYY-MM-DD` | Schedule date (default today, UTC) |
| `--game-pk N` | Skip the schedule search and watch this game |
| `--interval SEC` | Seconds between feed polls (default 10) |
| `--timeout MIN` | Stop after this many minutes (default 60). Also bounds the wait for a game to start; the schedule is re-polled every 60 s |

Each poll prints the feed `metaData.timeStamp`, inning and state, score, play count
and pitches with speed data. The probe stops when the game is `Final` or at the
timeout, prints a summary (polls, feed changes, longest gap between changes, lag
between feed timestamp and wall clock, whether pitch speed data is present) and
writes `./live-probe-{gamePk}.json` (git-ignored). `metaData.timeStamp` is UTC in
the form `yyyyMMdd_HHmmss`. Lag includes the age of the last feed update, so it
is an upper bound on delivery delay.

Behind a corporate proxy, set `NODE_OPTIONS=--use-system-ca` (PowerShell:
`$env:NODE_OPTIONS='--use-system-ca'`), as for the loader.
