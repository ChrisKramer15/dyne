"""Convert the enriched players workbook to JSON for scripts/load-players.mjs.

Age is dropped on purpose (the database computes it from birth_date), as are
Retired, RetiredDate and RetireType (constant or empty) and BirthCountryApi
(identical to BirthCountry).

Usage: python export_players_json.py <input.xlsx> <output.json>
"""
import json
import sys
from datetime import date, datetime

import openpyxl

# workbook column -> database column
COLUMNS = {
    "PlayerId": "id",
    "FirstName": "first_name",
    "LastName": "last_name",
    "Position": "position",
    "Bats": "bats",
    "Throws": "throws",
    "BirthDate": "birth_date",
    "BirthCity": "birth_city",
    "BirthStateProvince": "birth_state_province",
    "BirthCountry": "birth_country",
    "Height": "height",
    "Weight": "weight",
    "Active": "active",
    "MlbDebut": "mlb_debut_date",
    "CurrentTeam": "current_team",
    "CurrentOrg": "current_org",
    "Status": "status",
    "LastSeasonSeen": "last_season_seen",
    "LastLevelSeen": "last_level_seen",
    "HeadshotUrl": "headshot_url",
}


def clean(col, v):
    if v is None or v == "":
        return None
    if isinstance(v, (datetime, date)):
        return v.date().isoformat() if isinstance(v, datetime) else v.isoformat()
    if col == "Active":
        return str(v).strip().lower() == "true"
    if col in ("PlayerId", "Weight", "LastSeasonSeen"):
        return int(v)
    return str(v).strip()


def main(src, dst):
    # data_only=False: Age is a formula and is not exported anyway.
    ws = openpyxl.load_workbook(src, read_only=True)["Players"]
    rows = ws.iter_rows(values_only=True)
    header = list(next(rows))
    missing = [c for c in COLUMNS if c not in header]
    if missing:
        sys.exit(f"workbook is missing columns: {missing}")
    idx = {c: header.index(c) for c in COLUMNS}
    out = [{COLUMNS[c]: clean(c, r[i]) for c, i in idx.items()} for r in rows]
    with open(dst, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False)
    print(f"wrote {len(out)} players to {dst}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
