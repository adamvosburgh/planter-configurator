"""Phase 1: score 2x2-block windows in lower Manhattan to pick the step-2 site.

Run:  .venv/bin/python data/processing/01_site_candidates.py
Out:  data/temp/site_candidates/  (raw downloads, width raster, table, maps)

Sidewalk widths: Meli Harvey's finished dataset isn't published as a file (her repo ignores it;
the live map reads Mapbox tiles), so widths are measured here with a simpler version of her
method: rasterize the Planimetric sidewalk polygons at 1 ft, take the distance transform, and
read width = 2 x distance along the ridge (the centerline). [assumption] accurate to about +-1 ft.
"""
import json
import os
import sys

import geopandas as gpd
import numpy as np
import pandas as pd
import requests
from PIL import Image, ImageDraw
from scipy import ndimage
from shapely.geometry import box

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, "data", "temp", "site_candidates")
RAW = os.path.join(OUT, "raw")
PLUTO = os.path.join(os.path.dirname(ROOT), "pluto-embeddings", "data", "original",
                     "nyc_mappluto_26v2_fgdb", "MapPLUTO26v2.gdb")
os.makedirs(RAW, exist_ok=True)

# Study area: Canal St to 14th St, Hudson St to 1st Ave (lon/lat).
W, S, E, N = -74.0115, 40.7190, -73.9820, 40.7385
CRS = "EPSG:2263"          # NY State Plane Long Island, feet
PX = 1.0                   # raster cell, ft
WIN = 800.0                # [assumption] a 2x2-block window ~ 800 ft square
STEP = 200.0               # window scan step, ft
MAX_W = 40.0               # ridge widths above this are corners/plazas, ignored
MIN_HALF = 3.0             # ridge cells closer than this to an edge are spurs, ignored

SODA = "https://data.cityofnewyork.us/resource/{id}.geojson"
LAYERS = {  # name: (dataset id, geometry field)
    "sidewalk": ("52n9-sdep", "the_geom"),
    "hydrants": ("5bgh-vtsn", "the_geom"),
    "trees": ("hn5i-inap", "location"),
    "meters": ("693u-uax6", "location"),
}


def fetch(name):
    path = os.path.join(RAW, f"{name}.geojson")
    if not os.path.exists(path):
        ds, geom = LAYERS[name]
        poly = f"POLYGON(({W} {S},{E} {S},{E} {N},{W} {N},{W} {S}))"
        r = requests.get(SODA.format(id=ds), params={
            "$where": f"intersects({geom}, '{poly}')", "$limit": 200000}, timeout=300)
        r.raise_for_status()
        with open(path, "w") as f:
            f.write(r.text)
    g = gpd.read_file(path)
    print(f"{name}: {len(g)}", file=sys.stderr)
    return g.set_crs(4326, allow_override=True).to_crs(CRS)


def width_ridge(sw, x0, y0, nx, ny):
    """Return (xs, ys, widths) of centerline cells in feet."""
    img = Image.new("L", (nx, ny), 0)
    d = ImageDraw.Draw(img)
    to_px = lambda cs: [((x - x0) / PX, (y0 + ny * PX - y) / PX) for x, y in cs]
    for geom in sw.geometry:
        for p in getattr(geom, "geoms", [geom]):
            d.polygon(to_px(p.exterior.coords), fill=1)
            for h in p.interiors:
                d.polygon(to_px(h.coords), fill=0)
    mask = np.array(img, dtype=bool)
    xs, ys, ws = [], [], []
    T, O = 2000, 64
    for r0 in range(0, ny, T):
        for c0 in range(0, nx, T):
            ra, rb = max(r0 - O, 0), min(r0 + T + O, ny)
            ca, cb = max(c0 - O, 0), min(c0 + T + O, nx)
            m = mask[ra:rb, ca:cb]
            if not m.any():
                continue
            edt = ndimage.distance_transform_edt(m) * PX
            ridge = m & (edt >= ndimage.maximum_filter(edt, size=3) - 1e-9) & (edt >= MIN_HALF)
            rr, cc = np.nonzero(ridge)
            keep = (rr + ra >= r0) & (rr + ra < r0 + T) & (cc + ca >= c0) & (cc + ca < c0 + T)
            rr, cc = rr[keep], cc[keep]
            w = 2 * edt[rr, cc] - 0.5 * PX   # [assumption] half-cell correction
            ok = w <= MAX_W
            xs.append(x0 + (cc[ok] + ca + 0.5) * PX)
            ys.append(y0 + ny * PX - (rr[ok] + ra + 0.5) * PX)
            ws.append(w[ok])
    return np.concatenate(xs), np.concatenate(ys), np.concatenate(ws), mask


def main():
    layers = {k: fetch(k) for k in LAYERS}
    area = gpd.GeoSeries([box(W, S, E, N)], crs=4326).to_crs(CRS).total_bounds
    x0, y0, x1, y1 = np.floor(area[0]), np.floor(area[1]), np.ceil(area[2]), np.ceil(area[3])
    nx, ny = int((x1 - x0) / PX), int((y1 - y0) / PX)
    print(f"raster {nx} x {ny}", file=sys.stderr)
    rx, ry, rw, mask = width_ridge(layers["sidewalk"], x0, y0, nx, ny)
    np.savez_compressed(os.path.join(OUT, "ridge.npz"), x=rx, y=ry, w=rw, x0=x0, y0=y0, px=PX)

    lots = gpd.read_file(PLUTO, bbox=(x0, y0, x1, y1),
                         columns=["BBL", "Address", "LandUse", "BldgClass", "RetailArea",
                                  "ComArea", "HistDist", "LotFront"])
    lots["retail"] = lots["RetailArea"].fillna(0) > 0
    lots["hist"] = lots["HistDist"].notna() & (lots["HistDist"].astype(str).str.len() > 0)
    lc = lots.geometry.representative_point()
    lots["lx"], lots["ly"] = lc.x, lc.y
    lots[["BBL", "Address", "LandUse", "BldgClass", "RetailArea", "HistDist", "retail", "hist",
          "geometry"]].to_file(os.path.join(OUT, "lots.gpkg"))
    pts = {k: np.c_[layers[k].geometry.x, layers[k].geometry.y] for k in ("hydrants", "trees", "meters")}

    rows = []
    for wx in np.arange(x0, x1 - WIN + 1, STEP):
        for wy in np.arange(y0, y1 - WIN + 1, STEP):
            inr = (rx >= wx) & (rx < wx + WIN) & (ry >= wy) & (ry < wy + WIN)
            n = inr.sum()
            if n < 1500:   # [assumption] < ~1,500 ft of centerline: mostly not sidewalk
                continue
            w = rw[inr]
            inl = (lots.lx >= wx) & (lots.lx < wx + WIN) & (lots.ly >= wy) & (lots.ly < wy + WIN)
            L = lots[inl]
            if len(L) < 10:
                continue
            row = dict(x=wx, y=wy, ft=int(n * PX),
                       narrow=float((w < 12.5).mean()), mid=float(((w >= 12.5) & (w < 15)).mean()),
                       wide=float((w >= 15).mean()), median_w=float(np.median(w)),
                       lots=len(L), retail=float(L["retail"].mean()), hist=float(L["hist"].mean()))
            for k, p in pts.items():
                row[k] = int(((p[:, 0] >= wx) & (p[:, 0] < wx + WIN) & (p[:, 1] >= wy) & (p[:, 1] < wy + WIN)).sum())
            rows.append(row)
    df = pd.DataFrame(rows)
    # [assumption] score: ground-floor retail share x a width mix near "mostly >= 12.5 ft, some narrow"
    elig = df.mid + df.wide
    df["score"] = df.retail * np.clip(1 - abs(elig - 0.8) / 0.4, 0, 1) * np.clip(df.narrow / 0.1, 0, 1)
    df.sort_values("score", ascending=False).to_csv(os.path.join(OUT, "windows.csv"), index=False)
    print(df.sort_values("score", ascending=False).head(15).to_string(), file=sys.stderr)


if __name__ == "__main__":
    main()
