"""Bus stop zones along the curb, from the DOT bus-stop signs (local data only).

DOT wants planters 15 ft from a bus stop, along its entire length (Permanent Planter Guidelines
p.14). The stop is read as the curb zone the bus uses (Adam, 12-21). A bus needs room to pull in,
so a stop runs from the start of its block (the upstream end, in the bus's direction of travel)
to its last sign downstream (Adam, 12-21).

Signs: data/original/site/broadway-e13/signs.json, "BUS STOP SIGN" (SP-477) only; Access-A-Ride
stops are left out [Claude, 12-21: paratransit loading zones, not bus stops; flagged]. Signs on
one block face (same street, cross streets and side) make one stop.
Side: the signs' side_of_street (N/S/E/W). Their coordinates can't tell: on Broadway they sit
near the centerline. Direction: the centerline's trafdir (FT with the digitizing, TF against). On
a two-way street the bus drives on the right, so its curb is on its right.

Writes data/production/site/broadway-e13-bus.json: [{"zone": [x0, y0, x1, y1], "signs": [[x, y], ...]}, ...]
in site feet. The zone runs from the block's upstream end to the last sign; zone ends and signs are
all placed 2 ft off that side's curb, in the roadway, at their position along the centerline (the
app snaps them to the nearest curb line). 12-21: signs added, so the app can draw the poles.

Run from the repo root:  .venv/bin/python data/processing/09_bus_stops.py
"""
import json
import os
from collections import defaultdict

import geopandas as gpd
import numpy as np
from shapely.geometry import Point
from shapely.ops import linemerge

SITE = "broadway-e13"
WINDOW = (986462, 206027, 987262, 206827)
OX, OY = (WINDOW[0] + WINDOW[2]) / 2, (WINDOW[1] + WINDOW[3]) / 2
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RAW = os.path.join(ROOT, "data", "original", "site", SITE)
OUT = os.path.join(ROOT, "data", "production", "site", f"{SITE}-bus.json")
COMPASS = {"N": (0, 1), "S": (0, -1), "E": (1, 0), "W": (-1, 0)}  # side_of_street, as a direction (EPSG:2263 is north-up)


def main():
    cl = gpd.read_file(os.path.join(RAW, "centerline.geojson")).set_crs(4326, allow_override=True).to_crs(2263)
    signs = json.load(open(os.path.join(RAW, "signs.json")))
    stops = defaultdict(list)
    for s in signs:
        d = s.get("sign_description", "").upper()
        if "BUS STOP SIGN" not in d or not s.get("sign_x_coord"):
            continue
        key = (s["on_street"], s["from_street"], s["to_street"], s["side_of_street"])
        stops[key].append(Point(float(s["sign_x_coord"]), float(s["sign_y_coord"])))
    out = []
    for key, pts in stops.items():
        mid = Point(np.mean([p.x for p in pts]), np.mean([p.y for p in pts]))
        i = cl.distance(mid).idxmin()
        g = cl.geometry[i]
        g = linemerge(g) if g.geom_type == "MultiLineString" else g
        if g.geom_type == "MultiLineString":
            g = max(g.geoms, key=lambda x: x.length)
        ss = [g.project(p) for p in pts]
        # Which side of the centerline the stop is on: + left of the digitizing, - right.
        a = g.interpolate(ss[0])
        b = g.interpolate(min(g.length, ss[0] + 1))
        t = np.array([b.x - a.x, b.y - a.y])
        cx, cy = COMPASS[key[3]]
        side = np.sign(-t[1] * cx + t[0] * cy)  # the left normal (-t.y, t.x) against the compass side
        td = cl.trafdir[i]
        go = 1 if td == "FT" else -1 if td == "TF" else (1 if side < 0 else -1)  # two-way: drive on the right
        s_up = 0.0 if go > 0 else g.length
        s_end = max(ss) if go > 0 else min(ss)
        off = max(2.0, float(cl.streetwidth[i]) / 2 - 2)  # 2 ft short of the curb [assumption: curb at half the street width]
        def at(s):
            p = g.interpolate(s)
            q = g.interpolate(min(g.length, s + 1)) if s < g.length - 1 else g.interpolate(s - 1)
            u = np.array([q.x - p.x, q.y - p.y]) * (1 if s < g.length - 1 else -1)
            u = u / np.linalg.norm(u)
            n = np.array([-u[1], u[0]]) * side  # toward the signs' side
            return p.x + n[0] * off - OX, p.y + n[1] * off - OY
        x0, y0 = at(s_up)
        x1, y1 = at(s_end)
        sg = [[round(v, 1) for v in at(si)] for si in sorted(set(round(v, 1) for v in ss))]
        out.append({"zone": [round(x0, 1), round(y0, 1), round(x1, 1), round(y1, 1)], "signs": sg})
        print(f"{key[0].split()[-2:]} {key[3]} ({key[1].strip()} - {key[2].strip()}): {len(pts)} signs, {td}, "
              f"zone {abs(s_end - s_up):.0f} ft of a {g.length:.0f} ft block")
    with open(OUT, "w") as f:
        json.dump(out, f, separators=(",", ":"))
    print(f"{len(out)} stops -> {OUT}")


if __name__ == "__main__":
    main()
