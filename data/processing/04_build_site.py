"""Phase 2: turn the raw site downloads into one JSON file the app loads.

Run from the repo root (after 03_fetch_site.py):
    .venv/bin/python data/processing/04_build_site.py

In:   data/original/site/broadway-e13/*  and the local MapPLUTO 26v2 (../pluto-embeddings)
Out:  data/production/site/broadway-e13.json
      data/temp/site_build/broadway-e13_check.png   (overlay to check alignment by eye)

Coordinates are EPSG:2263 feet, shifted so the origin is the center of the site window
(x east, y north). Point objects get a footprint and height from OBJECT_TYPES below and are
turned to follow the nearest curb. Those sizes are assumptions; see the README.
"""
import datetime
import json
import os
import sys

import geopandas as gpd
import numpy as np
import pandas as pd
from PIL import Image, ImageDraw
from scipy import ndimage
from shapely import STRtree
from shapely.geometry import Point, box
from shapely.ops import unary_union

SITE = "broadway-e13"
NAME = "Broadway / E 13 St"
CRS = "EPSG:2263"
WINDOW = (986462, 206027, 987262, 206827)   # the 2x2-block site, from 01_site_candidates
EXTENT = (986112, 205677, 987612, 207177)   # window + 350 ft buffer, as fetched in 03
OX, OY = (WINDOW[0] + WINDOW[2]) / 2, (WINDOW[1] + WINDOW[3]) / 2

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RAW = os.path.join(ROOT, "data", "original", "site", SITE)
OUT = os.path.join(ROOT, "data", "production", "site", f"{SITE}.json")
CHECK = os.path.join(ROOT, "data", "temp", "site_build", f"{SITE}_check.png")
PLUTO = os.path.join(os.path.dirname(ROOT), "pluto-embeddings", "data", "original",
                     "nyc_mappluto_26v2_fgdb", "MapPLUTO26v2.gdb")

SIMPLIFY = 0.25   # ft, polygon/line simplification tolerance
PX = 1.0          # ft, width raster cell (same method as 01_site_candidates)
MIN_HALF = 3.0    # ft, ridge cells closer than this to an edge are spurs
MAX_W = 60.0      # ft, widths above this are plazas/corners; kept but capped
WIDTH_CELL = 2.0  # ft, ridge points are averaged into cells this size to keep the file small

# [assumption] Typical sizes, in ft. l = along the curb, w = across it, h = height.
OBJECT_TYPES = {
    "hydrant":      {"l": 1.5, "w": 1.5, "h": 2.5, "label": "hydrant"},
    "tree_pit":     {"l": 10, "w": 5, "h": 0.3, "label": "tree pit"},   # DOT standard 5x10
    "meter":        {"l": 1.5, "w": 1.0, "h": 5.5, "label": "parking meter"},
    "bus_shelter":  {"l": 14, "w": 5, "h": 8, "label": "bus shelter"},
    "bike_rack":    {"l": 2.5, "w": 0.25, "h": 3, "label": "bike rack"},
    "bike_wave":    {"l": 9, "w": 1, "h": 3, "label": "bike rack (wave)"},
    "bike_corral":  {"l": 20, "w": 6, "h": 3, "label": "bike corral"},
    "bench":        {"l": 6, "w": 2, "h": 1.5, "label": "bench"},
    "leaning_bar":  {"l": 6, "w": 1, "h": 3.5, "label": "leaning bar"},
    "linknyc":      {"l": 3, "w": 1, "h": 9.5, "label": "LinkNYC kiosk"},
    "subway_stair": {"l": 15, "w": 6, "h": 3.5, "label": "subway stair"},   # orientation unknown: along curb
    "subway_easement": {"l": 4, "w": 4, "h": 0.2, "label": "subway entrance (in building)"},
}

# [assumption, 12-21] Distance from the curb to the center, ft. In the source data hydrants sit
# ~8 ft in from the curb (median of 79) and meters on the curb line itself, which isn't where
# they stand; both are moved to these offsets, keeping their position along the curb.
CURB_OFFSET = {"hydrant": 2.0, "meter": 1.5}


def load(name):
    g = gpd.read_file(os.path.join(RAW, f"{name}.geojson"))
    return g.set_crs(4326, allow_override=True).to_crs(CRS) if len(g) else g


def r1(v):
    return round(float(v), 1)


def xy(coords):
    return [[r1(x - OX), r1(y - OY)] for x, y in coords]


def polys(geom):
    """Polygon/MultiPolygon -> list of polygons, each a list of rings (outer first)."""
    out = []
    for p in getattr(geom, "geoms", [geom]):
        if p.is_empty or p.geom_type != "Polygon":
            continue
        out.append([xy(p.exterior.coords)] + [xy(h.coords) for h in p.interiors])
    return out


def lines(geom):
    return [xy(l.coords) for l in getattr(geom, "geoms", [geom]) if not l.is_empty]


def clip(gdf, ext):
    g = gdf.copy()
    g["geometry"] = g.geometry.intersection(ext).simplify(SIMPLIFY)
    return g[~g.geometry.is_empty]


def width_points(sw, ext):
    """Centerline points (x, y, width) inside ext, measured as in 01_site_candidates."""
    x0, y0, x1, y1 = ext.bounds
    m = 60.0  # margin so the distance transform sees whole sidewalks at the edge
    x0, y0, x1, y1 = x0 - m, y0 - m, x1 + m, y1 + m
    nx, ny = int((x1 - x0) / PX), int((y1 - y0) / PX)
    img = Image.new("L", (nx, ny), 0)
    d = ImageDraw.Draw(img)
    to_px = lambda cs: [((x - x0) / PX, (y1 - y) / PX) for x, y in cs]
    for geom in sw.geometry:
        for p in getattr(geom, "geoms", [geom]):
            d.polygon(to_px(p.exterior.coords), fill=1)
            for h in p.interiors:
                d.polygon(to_px(h.coords), fill=0)
    mask = np.array(img, dtype=bool)
    edt = ndimage.distance_transform_edt(mask) * PX
    ridge = mask & (edt >= ndimage.maximum_filter(edt, size=3) - 1e-9) & (edt >= MIN_HALF)
    rr, cc = np.nonzero(ridge)
    df = pd.DataFrame({
        "x": x0 + (cc + 0.5) * PX,
        "y": y1 - (rr + 0.5) * PX,
        "w": np.minimum(2 * edt[rr, cc] - 0.5 * PX, MAX_W),   # [assumption] half-cell correction
    })
    bx0, by0, bx1, by1 = ext.bounds
    df = df[(df.x >= bx0) & (df.x <= bx1) & (df.y >= by0) & (df.y <= by1)]
    df["k"] = (df.x // WIDTH_CELL).astype(int).astype(str) + "_" + (df.y // WIDTH_CELL).astype(int).astype(str)
    return df.groupby("k")[["x", "y", "w"]].mean().reset_index(drop=True)


class Curbs:
    """Nearest-curb lookup: returns the curb direction (radians from +x) at a point."""

    def __init__(self, curbs):
        self.parts = [l for g in curbs.geometry for l in getattr(g, "geoms", [g]) if l.length > 1]
        self.tree = STRtree(self.parts)

    def angle(self, pt):
        line = self.parts[self.tree.nearest(pt)]
        s = line.project(pt)
        a = line.interpolate(max(s - 1, 0))
        b = line.interpolate(min(s + 1, line.length))
        ang = float(np.arctan2(b.y - a.y, b.x - a.x))
        # fold to [-pi/2, pi/2): a box looks the same turned 180 degrees
        return round((ang + np.pi / 2) % np.pi - np.pi / 2, 3)

    def snap(self, pt, dist, walk):
        """pt moved to dist ft from the nearest curb, on the side where the sidewalk is."""
        line = self.parts[self.tree.nearest(pt)]
        q = line.interpolate(line.project(pt))
        a = line.interpolate(max(line.project(pt) - 1, 0))
        b = line.interpolate(min(line.project(pt) + 1, line.length))
        tx, ty = b.x - a.x, b.y - a.y
        n = np.hypot(tx, ty) or 1
        nx, ny = -ty / n, tx / n
        if not walk.contains(Point(q.x + nx, q.y + ny)):
            nx, ny = -nx, -ny
        return Point(q.x + nx * dist, q.y + ny * dist)


def obj(kind, oid, pt, curbs, attrs):
    return {"id": oid, "type": kind, "x": r1(pt.x - OX), "y": r1(pt.y - OY),
            "rot": curbs.angle(pt), "attrs": {k: v for k, v in attrs.items() if v not in (None, "", "nan")}}


def s(v):
    return None if v is None or (isinstance(v, float) and np.isnan(v)) else str(v).strip()


def num(v):
    return 0 if v is None or pd.isna(v) else int(v)


def main():
    ext = box(*EXTENT)
    sidewalk = load("sidewalk")
    curbs_raw = load("curbs")
    curbs = Curbs(curbs_raw)
    walk = sidewalk.geometry.union_all()
    objects = []

    # Hydrants
    for _, r in load("hydrants").iterrows():
        objects.append(obj("hydrant", f"hyd-{r.unitid}", curbs.snap(r.geometry, CURB_OFFSET["hydrant"], walk), curbs, {}))

    # Tree pits: street planting spaces (park ones dropped), with the living tree if any
    trees = load("trees")
    trees = trees[trees.tpstructure == "Full"].set_index("plantingspaceglobalid")
    for _, r in load("planting_spaces").iterrows():
        if r.pssite != "Street" or str(r.psstatus).startswith("Retired"):
            continue
        a = {"status": s(r.psstatus), "street": s(r.streetname)}
        if r.globalid in trees.index:
            t = trees.loc[[r.globalid]].iloc[0]
            a.update(species=s(t.genusspecies), dbh=s(t.dbh), condition=s(t.tpcondition))
        objects.append(obj("tree_pit", f"pit-{r.objectid}", r.geometry, curbs, a))

    for _, r in load("meters").iterrows():
        objects.append(obj("meter", f"mtr-{r.meter_number}", curbs.snap(r.geometry, CURB_OFFSET["meter"], walk), curbs,
                           {"status": s(r.status), "street": s(r.on_street)}))
    for _, r in load("bus_shelters").iterrows():
        objects.append(obj("bus_shelter", f"bus-{r.shelter_id}", r.geometry, curbs,
                           {"street": s(r.on_street)}))
    rack = {"Wave Rack": "bike_wave", "Bike Corral": "bike_corral"}
    for _, r in load("bike_racks").iterrows():
        objects.append(obj(rack.get(r.racktype, "bike_rack"), f"rack-{r.site_id}-{_}", r.geometry,
                           curbs, {"rack": s(r.racktype)}))
    for _, r in load("seating").iterrows():
        kind = "leaning_bar" if r.asset_subtype == "LEANING BAR" else "bench"
        objects.append(obj(kind, f"seat-{r.siteid}", r.geometry, curbs, {"model": s(r.asset_subtype)}))
    for _, r in load("linknyc").iterrows():
        objects.append(obj("linknyc", f"link-{r.link_site_id}", r.geometry, curbs,
                           {"address": s(r.street_address), "status": s(r.link_installation_status)}))
    for i, r in load("subway").reset_index(drop=True).iterrows():
        kind = "subway_stair" if r.entrance_type == "Stair" else "subway_easement"
        objects.append(obj(kind, f"sub-{i}", r.geometry, curbs,
                           {"station": s(r.stop_name), "routes": s(r.daytime_routes),
                            "entrance": s(r.entrance_type)}))

    # Sign poles are left out: in this extract the sign x/y sit a median ~15 ft into the
    # roadway (they look placed along the street centerline, not at the pole), so they
    # can't be placed reliably. The general warnings panel covers them instead.

    objects = [o for o in objects if ext.contains(Point(o["x"] + OX, o["y"] + OY))]

    # Lots (MapPLUTO), keyed by BBL; buildings point to them
    lots = gpd.read_file(PLUTO, layer="MapPLUTO_26v2_clipped", bbox=EXTENT,
                         columns=["BBL", "Address", "LandUse", "BldgClass", "RetailArea",
                                  "ComArea", "NumFloors", "HistDist", "Landmark"])
    dining = load("dining")
    dining_by_bbl = dining.groupby("bbl")["license_type"].agg(lambda v: sorted(set(v))).to_dict()
    lot_out = {}
    for _, r in lots.iterrows():
        bbl = str(int(r.BBL))
        lot_out[bbl] = {k: v for k, v in {
            "address": s(r.Address), "landUse": s(r.LandUse), "bldgClass": s(r.BldgClass),
            "retailArea": num(r.RetailArea), "comArea": num(r.ComArea),
            "floors": s(r.NumFloors), "histDist": s(r.HistDist), "landmark": s(r.Landmark),
            "dining": dining_by_bbl.get(bbl),
        }.items() if v not in (None, "", "nan")}
    unmatched = [b for b in dining_by_bbl if b not in lot_out]

    buildings = clip(load("buildings"), ext)
    bld_out = [{"bin": s(r.bin), "bbl": s(r.mappluto_bbl), "h": r1(float(r.height_roof or 0)),
                "polys": polys(r.geometry)} for _, r in buildings.iterrows()]
    lot_polys = clip(lots.to_crs(CRS), ext)
    lot_geo = [{"bbl": str(int(r.BBL)), "polys": polys(r.geometry)} for _, r in lot_polys.iterrows()]

    widths = width_points(sidewalk, ext)

    # Infill: the slivers between the sidewalk and the lots (up to ~8 ft wide), which otherwise
    # show as roadway along the building fronts. Pieces touching a curb are left out.
    both = unary_union(list(sidewalk.geometry) + list(lot_polys.geometry))
    gap = both.buffer(4, join_style="mitre").buffer(-4, join_style="mitre").difference(both)
    curb_lines = unary_union(list(curbs_raw.geometry)).buffer(0.5)
    infill = [g for g in getattr(gap, "geoms", [gap]) if g.area > 1 and not g.intersects(curb_lines)]
    hist = load("historic")

    site = {
        "id": SITE, "name": NAME, "crs": CRS, "units": "ft", "origin": [OX, OY],
        "window": [WINDOW[0] - OX, WINDOW[1] - OY, WINDOW[2] - OX, WINDOW[3] - OY],
        "extent": [EXTENT[0] - OX, EXTENT[1] - OY, EXTENT[2] - OX, EXTENT[3] - OY],
        "built": datetime.date.today().isoformat(),
        "objectTypes": OBJECT_TYPES,
        "sidewalks": [p for g in clip(sidewalk, ext).geometry for p in polys(g)],
        "curbs": [l for g in clip(curbs_raw, ext).geometry for l in lines(g)],
        "pavementEdges": [l for g in clip(load("pavement_edge"), ext).geometry for l in lines(g)],
        "buildings": bld_out,
        "lots": lot_out,
        "lotShapes": lot_geo,
        "historic": [p for g in clip(hist, ext).geometry for p in polys(g)] if len(hist) else [],
        "widths": [[r1(x - OX), r1(y - OY), r1(w)] for x, y, w in widths[["x", "y", "w"]].values],
        "objects": objects,
        "infill": [p for g in infill for p in polys(g.intersection(ext).simplify(SIMPLIFY))],
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w") as f:
        json.dump(site, f, separators=(",", ":"))

    counts = pd.Series([o["type"] for o in objects]).value_counts().to_dict()
    print(f"objects {counts}")
    print(f"sidewalks {len(site['sidewalks'])}  curbs {len(site['curbs'])}  buildings {len(bld_out)}  "
          f"lots {len(lot_out)}  width points {len(site['widths'])}  historic {len(site['historic'])}")
    print(f"dining licenses {len(dining)}  (BBLs not in MapPLUTO: {unmatched})")
    print(f"wrote {OUT}  {os.path.getsize(OUT) / 1e3:.0f} KB")
    check_plot(site)


def check_plot(site):
    """Overlay the processed layers on the raw sidewalk polygons, for a check by eye."""
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    raw = load("sidewalk")
    fig, ax = plt.subplots(figsize=(11, 11))
    for g in raw.geometry:
        for p in getattr(g, "geoms", [g]):
            ax.fill(*np.array(p.exterior.coords).T - np.array([[OX], [OY]]), color="#ddd", lw=0)
    for b in site["buildings"]:
        for p in b["polys"]:
            ax.fill(*np.array(p[0]).T, color="#999", lw=0)
    for l in site["curbs"]:
        ax.plot(*np.array(l).T, color="k", lw=0.5)
    w = np.array(site["widths"])
    cls = np.where(w[:, 2] < 12.5, "#d7301f", np.where(w[:, 2] < 15, "#f4a259", "#2166ac"))
    ax.scatter(w[:, 0], w[:, 1], c=cls, s=1.5, lw=0)
    for o in site["objects"]:
        ax.plot(o["x"], o["y"], ".", ms=3, color="#2a9d3f" if o["type"] == "tree_pit" else "k")
    x0, y0, x1, y1 = site["window"]
    ax.plot([x0, x1, x1, x0, x0], [y0, y0, y1, y1, y0], color="k", lw=1, ls="--")
    e = site["extent"]
    ax.set_xlim(e[0], e[2]); ax.set_ylim(e[1], e[3]); ax.set_aspect("equal")
    ax.set_title(f"{site['name']}: processed layers over raw sidewalk (gray)", fontsize=10)
    os.makedirs(os.path.dirname(CHECK), exist_ok=True)
    fig.savefig(CHECK, dpi=110, bbox_inches="tight")
    print(f"wrote {CHECK}")


if __name__ == "__main__":
    sys.exit(main())
