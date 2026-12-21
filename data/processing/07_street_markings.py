"""Road markings from the street centerline (12-21): crosswalks, stop bars, lane lines and
direction arrows, so one-way and two-way streets read at a glance.

Run from the repo root (after 03_fetch_site.py):
    .venv/bin/python data/processing/07_street_markings.py

In:   data/original/site/broadway-e13/centerline.geojson, curbs.geojson
Out:  data/production/site/broadway-e13-streets.json  {"white": [ring, ...], "yellow": [ring, ...]}
      (rings in site feet, origin at the window center, as in 04_build_site)

The centerline (CSCL) gives each block's direction (trafdir) and lane counts. The positions of
the markings are not in any open dataset: they're laid out from the curbs by the rules below,
all [assumption]s after the NYC Street Design Manual's typical layouts. Check against Street View.
"""
import json
import os
import sys

import geopandas as gpd
import numpy as np
from shapely.geometry import LineString, Point, Polygon, box
from shapely.ops import substring, unary_union

SITE = "broadway-e13"
WINDOW = (986462, 206027, 987262, 206827)
EXTENT = (986112, 205677, 987612, 207177)
OX, OY = (WINDOW[0] + WINDOW[2]) / 2, (WINDOW[1] + WINDOW[3]) / 2
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RAW = os.path.join(ROOT, "data", "original", "site", SITE)
OUT = os.path.join(ROOT, "data", "production", "site", f"{SITE}-streets.json")

# [assumption] Layout, ft.
PARK = 8          # parking lane width; with one parking lane, it is put on the right-hand curb
LINE = 0.33       # 4 in. lane lines
DASH, SPACE = 10, 30
YELLOW_GAP = 0.5  # between the two lines of a double yellow
CW_FROM = 4       # crosswalk starts this far past the cross street's curb line
CW = 12           # crosswalk width
BAR, BAR_GAP = 2, 3   # crosswalk bars, across the street
STOP_GAP, STOP_W = 4, 2   # stop bar: this far before the crosswalk, this wide
ARROW_BACK = 20   # arrow tip this far before the stop bar
NODE = 4          # centerline ends this close share an intersection


def load(name):
    return gpd.read_file(os.path.join(RAW, f"{name}.geojson")).set_crs(4326, allow_override=True).to_crs(2263)


def unit(v):
    v = np.asarray(v, float)
    return v / (np.linalg.norm(v) or 1)


def half_widths(line, curbs):
    """Median distance from the centerline to the curb on its left and right, ft."""
    L, R = [], []
    for s in np.linspace(0.25, 0.75, 11) * line.length:
        p = np.array(line.interpolate(s).coords[0])
        t = unit(np.array(line.interpolate(min(s + 1, line.length)).coords[0]) - np.array(line.interpolate(max(s - 1, 0)).coords[0]))
        n = np.array([-t[1], t[0]])
        for side, out in ((1, L), (-1, R)):
            ray = LineString([p, p + side * n * 80])
            hit = ray.intersection(curbs)
            if hit.is_empty:
                continue
            pts = [g for g in getattr(hit, "geoms", [hit])]
            out.append(min(Point(p).distance(g) for g in pts))
    med = lambda v: float(np.median(v)) if v else None
    return med(L), med(R)


def strip(line, o0, o1, s0, s1):
    """Band between offsets o0 and o1 (left positive) along line from s0 to s1, as a polygon."""
    if s1 - s0 < 0.5:
        return None
    sub = substring(line, s0, s1)
    mid = (o0 + o1) / 2
    c = sub.offset_curve(mid) if mid else sub
    if c.is_empty:
        return None
    return c.buffer(abs(o1 - o0) / 2, cap_style="flat", join_style="mitre")


def para(N, a, nb, o0, o1, d0, d1):
    """Parallelogram across street A at node N: A-offsets o0..o1 (along a's left normal),
    between lines parallel to the cross street at distances d0..d1 from its centerline."""
    ap = np.array([-a[1], a[0]])
    c = float(np.dot(a, nb))
    P = lambda o, d: N + o * ap + a * (d - o * float(np.dot(ap, nb))) / c
    return Polygon([P(o0, d0), P(o1, d0), P(o1, d1), P(o0, d1)])


def arrow(tip, d, w=0.75, shaft=6, head=3, hw=1.25):
    d = unit(d)
    n = np.array([-d[1], d[0]])
    b = tip - d * head
    t = b - d * shaft
    return Polygon([t + n * w / 2, b + n * w / 2, b + n * hw, tip, b - n * hw, b - n * w / 2, t - n * w / 2])


def main():
    cl = load("centerline")
    curbs = unary_union(list(load("curbs").geometry))
    segs = []
    for _, r in cl.iterrows():
        g = r.geometry
        g = max(getattr(g, "geoms", [g]), key=lambda x: x.length)
        if g.length < 40 or str(r.rw_type) != "1":
            continue
        hl, hr = half_widths(g, curbs)
        if hl is None or hr is None:
            continue
        segs.append({"g": g, "name": r.full_street_name, "dir": r.trafdir,
                     "lanes": int(r.number_travel_lanes or 0), "park": int(r.number_park_lanes or 0),
                     "hl": hl, "hr": hr})

    white, yellow = [], []
    for A in segs:
        g = A["g"]
        cs = np.array(g.coords)
        ends = []  # per end: distance along g where the block's markings stop, and whether traffic arrives there
        for at_start in (True, False):
            N = cs[0] if at_start else cs[-1]
            a = unit((np.array(g.interpolate(20).coords[0]) if at_start else np.array(g.interpolate(g.length - 20).coords[0])) - N)
            best = None
            for B in segs:
                if B is A or B["name"] == A["name"]:
                    continue
                bc = np.array(B["g"].coords)
                for bN, bnext in ((bc[0], B["g"].interpolate(20)), (bc[-1], B["g"].interpolate(B["g"].length - 20))):
                    if np.linalg.norm(bN - N) > NODE:
                        continue
                    b = unit(np.array(bnext.coords[0]) - bN)
                    if abs(np.dot(a, b)) > 0.85:
                        continue
                    if best is None or abs(np.dot(a, b)) < abs(np.dot(a, best[1])):
                        best = (B, b)
            if best is None:
                ends.append(None)
                continue
            B, b = best
            nb = np.array([-b[1], b[0]])
            if np.dot(nb, a) < 0:
                nb = -nb
            # B's half width on A's side: left of B's digitizing direction or right of it.
            bdig = unit(np.array(B["g"].coords[1]) - np.array(B["g"].coords[0]))
            hwB = B["hl"] if bdig[0] * a[1] - bdig[1] * a[0] > 0 else B["hr"]
            d0 = hwB + CW_FROM
            d1 = d0 + CW
            # A's curbs, in a's frame: a's left is A's left when walking from the start.
            oL, oR = (A["hl"], -A["hr"]) if at_start else (A["hr"], -A["hl"])
            for o in np.arange(oR + 1, oL - BAR + 0.01, BAR + BAR_GAP):
                white.append(para(N, a, nb, o, o + BAR, d0, d1))
            stop = d1 + STOP_GAP
            ends.append({"N": N, "a": a, "nb": nb, "oL": oL, "oR": oR, "stop": stop,
                         "s": float(stop / max(np.dot(a, nb), 0.3))})

        # Lanes between the ends (or the whole segment where an end has no cross street).
        s0 = ends[0]["s"] + STOP_W if ends[0] else 0
        s1 = g.length - (ends[1]["s"] + STOP_W if ends[1] else 0)
        if s1 - s0 < 20 or A["lanes"] < 1:
            continue
        pl = PARK if A["park"] >= 2 else 0
        pr = PARK if A["park"] >= 1 else 0
        lo, hi = -A["hr"] + pr, A["hl"] - pl
        n = A["lanes"]
        w = (hi - lo) / n
        if w < 8:
            continue
        # Lane directions: +1 = with the digitizing, -1 = against. Two-way: right half with it.
        if A["dir"] == "TW":
            nr = (n + 1) // 2
            dirs = [1] * nr + [-1] * (n - nr)
        else:
            dirs = [1 if A["dir"] == "FT" else -1] * n
        for i in range(1, n):
            o = lo + i * w
            if dirs[i] != dirs[i - 1]:
                for k in (-1, 1):
                    yellow.append(strip(g, o + k * YELLOW_GAP / 2 - LINE / 2, o + k * YELLOW_GAP / 2 + LINE / 2, s0, s1))
            else:
                for d in np.arange(s0 + 5, s1 - DASH, DASH + SPACE):
                    white.append(strip(g, o - LINE / 2, o + LINE / 2, d, d + DASH))
        # Stop bars and arrows where traffic arrives.
        for i, d in enumerate(dirs):
            o = lo + (i + 0.5) * w
            end = ends[1] if d == 1 else ends[0]
            s_end = s1 if d == 1 else s0
            if end:
                # Parallel to the crosswalk. Lane offsets are left of the digitizing direction;
                # at the far end, a points back along the street, so they flip.
                o0, o1 = (lo + i * w, lo + (i + 1) * w) if d == -1 else (-(lo + (i + 1) * w), -(lo + i * w))
                white.append(para(end["N"], end["a"], end["nb"], o0, o1, end["stop"], end["stop"] + STOP_W))
            s_tip = s_end - ARROW_BACK if d == 1 else s_end + ARROW_BACK
            if not (s0 + 10 < s_tip < s1 - 10):
                continue
            tip = np.array(g.interpolate(s_tip).coords[0])
            t = unit(np.array(g.interpolate(min(s_tip + 1, g.length)).coords[0]) - np.array(g.interpolate(max(s_tip - 1, 0)).coords[0]))
            nrm = np.array([-t[1], t[0]])
            white.append(arrow(tip + nrm * o, t * d))

    ext = box(*EXTENT)
    ring = lambda p: [[round(x - OX, 2), round(y - OY, 2)] for x, y in p.exterior.coords]
    out = {}
    for key, polys in (("white", white), ("yellow", yellow)):
        rings = []
        for p in polys:
            if p is None or p.is_empty or not p.is_valid:
                continue
            p = p.intersection(ext)
            for q in getattr(p, "geoms", [p]):
                if q.geom_type == "Polygon" and q.area > 0.05:
                    rings.append(ring(q))
        out[key] = rings
    with open(OUT, "w") as f:
        json.dump(out, f, separators=(",", ":"))
    print(f"segments {len(segs)}  white {len(out['white'])}  yellow {len(out['yellow'])}  "
          f"wrote {OUT}  {os.path.getsize(OUT) / 1e3:.0f} KB")


if __name__ == "__main__":
    sys.exit(main())
