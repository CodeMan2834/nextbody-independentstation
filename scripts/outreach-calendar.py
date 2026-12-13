"""Refresh the offline calendar used by outreach. Requires holidays and tzdata."""
from collections import defaultdict
from datetime import date, timedelta
import json
from pathlib import Path

import holidays
import tzdata

MARKETS = """
AD AL AM AT AX AZ BA BE BG BY CH CY CZ DE DK EE ES FI FO FR GB GE GG GI GR HR HU
IE IM IS IT JE LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS RU SE SI SK SM TR VA XK
AE BH EG IL IQ IR JO KW LB OM PS QA SA SY YE BN ID KH LA MM MY PH SG TH TL VN KZ
""".split()
# Where the country alone does not identify a bank holiday calendar, include
# the listed regional calendars as well. Avoid using city patron days nationwide.
REGIONAL = {"GB", "ES", "DE", "MY", "CH", "AT"}
zones = defaultdict(list)
zone_table = Path(tzdata.__file__).parent / "zoneinfo/zone.tab"
for line in zone_table.read_text(encoding="utf-8").splitlines():
    if line and not line.startswith("#"):
        country, _, zone, *_ = line.split("\t")
        zones[country].append(zone)
zones["XK"] = ["Europe/Belgrade"]

years = list(range(date.today().year, date.today().year + 4))
output = Path(__file__).resolve().parents[1] / "src/lib/outreach/market-days.json"
markets = {}
for code in sorted(MARKETS):
    def calendar(subdivision=None):
        return holidays.country_holidays(code, subdiv=subdivision, years=years,
                                        observed=True, language="en_US")

    base = calendar()
    days = set(base)
    if code in REGIONAL:
        for region in base.subdivisions:
            days.update(calendar(region))
    # Allow a day either way for holiday dates still marked as estimates.
    for day, name in base.items():
        if "estimated" in name.lower():
            days.update([day - timedelta(days=1), day + timedelta(days=1)])
    weekend = sorted((d + 1) % 7 for d in base.weekend)
    if code == "MY":
        weekend = [0, 5, 6]  # Several states observe Friday and Saturday.
    if code == "PS":
        weekend = [5, 6]
    if not zones[code] or not weekend:
        raise ValueError(f"Missing market configuration for {code}")
    closed = {}
    for year in years:
        dates = sorted(d.strftime("%m%d") for d in days if d.year == year)
        if not dates:
            raise ValueError(f"Missing calendar for {code} {year}")
        closed[str(year)] = " ".join(dates)
    markets[code] = dict(zones=zones[code], weekend=weekend, closed=closed)

rows = [f'  "{code}": {json.dumps(info)}' for code, info in markets.items()]
output.write_text("{\n" + ",\n".join(rows) + "\n}\n", encoding="utf-8")
print(f"{len(markets)} markets, {years}, holidays {holidays.__version__}, tzdata {tzdata.__version__}")
