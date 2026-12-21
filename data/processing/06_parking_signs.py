"""Parking signs that keep the curb clear of parked cars, for drawing cars in the configurator.

Reads the DOT parking regulation signs downloaded by 03_fetch_site.py
(data/original/site/broadway-e13/signs.json) and keeps the ones that mean no parked car at
one typical moment, a weekday (Wednesday) at 1 PM [assumption]:
  no   NO STOPPING / NO STANDING / NO PARKING in force then (ANYTIME, or a time range that covers
       it), and hotel loading zones
  bus  bus stops (including Access-A-Ride stops)
Metered (HMP), commercial-vehicle, police, authorized-vehicle and street-cleaning-at-other-hours
signs are dropped: cars park there at that time.

Writes data/production/site/broadway-e13-signs.json: [x, y, kind] in site feet (same origin as
the site JSON). The sign coordinates sit out in the roadway; the app snaps each to its curb.

Run from the repo root:  .venv/bin/python data/processing/06_parking_signs.py
"""

import json
import re
from pathlib import Path

SRC = Path("data/original/site/broadway-e13/signs.json")
SITE = Path("data/production/site/broadway-e13.json")
OUT = Path("data/production/site/broadway-e13-signs.json")

DAY = "WEDNESDAY"
MINUTE = 13 * 60
DAYS = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"]
TIME = re.compile(r"(\d{1,2})(?::(\d\d))?(AM|PM)-(\d{1,2})(?::(\d\d))?(AM|PM)")


def minutes(h, m, ap):
    h = int(h) % 12 + (12 if ap == "PM" else 0)
    return h * 60 + int(m or 0)


def day_applies(text):
    if "ALL DAYS" in text or "EXCEPT SUNDAY" in text:
        return True
    for a, b in re.findall(r"(\w+DAY)-(\w+DAY)", text):  # a range like MONDAY-FRIDAY
        if a in DAYS and b in DAYS and DAYS.index(a) <= DAYS.index(DAY) <= DAYS.index(b):
            return True
    named = [d for d in DAYS if d in text]
    return not named or DAY in named  # no day named: every day


def in_force(desc):
    """True if the sign's regulation is in force at the chosen moment."""
    d = desc.replace("MIDNIGHT", "12AM").replace("NOON", "12PM")
    if "ANYTIME" in d:
        return True
    m = TIME.search(d)
    if not m:
        return "HOTEL LOADING" in d
    if not day_applies(d[: m.start()]):
        return False
    a = minutes(m.group(1), m.group(2), m.group(3))
    b = minutes(m.group(4), m.group(5), m.group(6))
    return a <= MINUTE < b if a < b else (MINUTE >= a or MINUTE < b)


def kind(desc):
    d = desc.upper()
    if "BUS STOP" in d and "PANEL" not in d:
        return "bus"
    if "EXCEPT AUTHORIZED" in d:  # authorized vehicles park there
        return None
    if re.search(r"NO (STOPPING|STANDING|PARKING)", d) and in_force(d):
        return "no"
    return None


def main():
    ox, oy = json.load(open(SITE))["origin"]
    out = []
    for s in json.load(open(SRC)):
        k = kind(s.get("sign_description", ""))
        if not k or not s.get("sign_x_coord"):
            continue
        out.append([round(float(s["sign_x_coord"]) - ox, 1), round(float(s["sign_y_coord"]) - oy, 1), k])
    json.dump({"moment": "weekday 1 PM", "signs": out}, open(OUT, "w"), separators=(",", ":"))
    print("%d signs kept (%d no parking/standing/stopping, %d bus stop) -> %s" % (
        len(out), sum(1 for o in out if o[2] == "no"), sum(1 for o in out if o[2] == "bus"), OUT))


if __name__ == "__main__":
    main()
