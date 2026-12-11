"""Add birthplace and headshot columns to the players workbook.

PlayerId in the workbook is the MLB Stats API (MLBAM) person id. Birthplace
comes from statsapi.mlb.com. The headshot URL is built from the id; no images
are downloaded.

Usage: python enrich_players.py <input.xlsx> <output.xlsx>
The input file is never modified.
"""
import json
import ssl
import sys
import time
import urllib.error
import urllib.request

from datetime import datetime

import openpyxl
from openpyxl.utils import get_column_letter

API = "https://statsapi.mlb.com/api/v1/people?personIds={ids}"
HEADSHOT = (
    "https://img.mlbstatic.com/mlb-photos/image/upload/"
    "d_people:generic:headshot:67:current.png/w_213,q_auto:best/"
    "v1/people/{id}/headshot/67/current"
)
BATCH = 400

# Certificate and hostname checks stay on. Python 3.13+ also sets
# VERIFY_X509_STRICT, which rejects chains from TLS-inspecting proxies whose
# CA cert lacks a critical Basic Constraints flag. Clear only that flag.
SSL_CTX = ssl.create_default_context()
SSL_CTX.verify_flags &= ~ssl.VERIFY_X509_STRICT
NEW_COLS = ["BirthCity", "BirthStateProvince", "BirthCountryApi", "HeadshotUrl"]


def fetch(ids):
    url = API.format(ids=",".join(map(str, ids)))
    last = None
    for attempt in range(5):
        try:
            with urllib.request.urlopen(url, timeout=60, context=SSL_CTX) as r:
                return {p["id"]: p for p in json.load(r).get("people", [])}
        except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
            last = e
            print(f"  retry {attempt + 1}: {e!r}", flush=True)
            time.sleep(2 ** attempt)
    raise RuntimeError(f"batch failed: {ids[0]}..{ids[-1]}: {last!r}")


def main(src, dst):
    wb = openpyxl.load_workbook(src)
    ws = wb["Players"]
    header = [c.value for c in ws[1]]
    id_col = header.index("PlayerId") + 1
    first_new = ws.max_column + 1
    for i, name in enumerate(NEW_COLS):
        ws.cell(row=1, column=first_new + i, value=name)

    ids = [ws.cell(row=r, column=id_col).value for r in range(2, ws.max_row + 1)]
    people = {}
    for i in range(0, len(ids), BATCH):
        people.update(fetch(ids[i : i + BATCH]))
        print(f"fetched {min(i + BATCH, len(ids))}/{len(ids)}", flush=True)

    missing = 0
    for offset, pid in enumerate(ids):
        row = offset + 2
        p = people.get(pid)
        if p is None:
            missing += 1
        vals = [
            p.get("birthCity") if p else None,
            p.get("birthStateProvince") if p else None,
            p.get("birthCountry") if p else None,
            HEADSHOT.format(id=pid),
        ]
        for i, v in enumerate(vals):
            ws.cell(row=row, column=first_new + i, value=v)

    # BirthDate is stored as text. Convert it to a real date, then make Age a
    # formula so it stays current instead of holding a stale snapshot.
    bd_col = header.index("BirthDate") + 1
    age_col = header.index("Age") + 1
    bd_letter = get_column_letter(bd_col)
    unparsed = 0
    for row in range(2, ws.max_row + 1):
        cell = ws.cell(row=row, column=bd_col)
        v = cell.value
        if isinstance(v, str):
            try:
                v = datetime.strptime(v.strip(), "%Y-%m-%d")
            except ValueError:
                v = None
        if v is None:
            unparsed += 1
            ws.cell(row=row, column=age_col, value=None)
            continue
        cell.value = v
        cell.number_format = "yyyy-mm-dd"
        ws.cell(row=row, column=age_col, value=f'=DATEDIF({bd_letter}{row},TODAY(),"Y")')
    print(f"rows without a usable BirthDate: {unparsed}")

    ws.auto_filter.ref = ws.dimensions
    wb.save(dst)
    print(f"saved {dst}; ids not returned by API: {missing}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
