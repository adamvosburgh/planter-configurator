"""Phase 2: download the raw layers for one site (a 2x2-block window plus a buffer).

Run from the repo root:
    .venv/bin/python data/processing/03_fetch_site.py

Writes data/original/site/broadway-e13/<layer>.geojson (signs: .json) and fetch_log.txt.
Files that already exist are skipped, so it is safe to rerun. About 2.5 MB in all.
Added 12-21: street centerlines and roadbed intersections (about 30 KB).
MapPLUTO is not downloaded; build_site reads the local copy in ../pluto-embeddings.
"""
import datetime
import json
import os
import sys

import requests

SITE = "broadway-e13"
# Site window (EPSG:2263, ft): x 986462-987262, y 206027-206827 (Broadway / E 13 St),
# plus a 350 ft buffer [assumption: about one block]. Same box in lon/lat:
W, S, E, N = -73.99328, 40.73121, -73.98787, 40.73533
X0, Y0, X1, Y1 = 986112, 205677, 987612, 207177

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, "data", "original", "site", SITE)
NYC = "https://data.cityofnewyork.us"
NYS = "https://data.ny.gov"
POLY = f"POLYGON(({W} {S},{E} {S},{E} {N},{W} {N},{W} {S}))"

# name: (portal, dataset id, filter). Filter kinds:
#   ("geom", field)        intersects(field, site polygon)
#   ("latlon", lat, lon)   numeric lat/lon columns within the box
#   ("xy", x, y)           numeric State Plane columns within the box (no map geometry)
LAYERS = {
    "sidewalk":        (NYC, "52n9-sdep", ("geom", "the_geom")),      # Planimetric: Sidewalk
    "curbs":           (NYC, "5xvt-8cbk", ("geom", "the_geom")),      # Planimetric: Curbs
    "pavement_edge":   (NYC, "vs44-rznx", ("geom", "the_geom")),      # Planimetric: Pavement Edge
    "buildings":       (NYC, "5zhs-2jue", ("geom", "the_geom")),      # Building footprints, height_roof
    "trees":           (NYC, "hn5i-inap", ("geom", "location")),      # Forestry Tree Points
    "planting_spaces": (NYC, "82zj-84is", ("geom", "location")),      # Forestry Planting Spaces
    "hydrants":        (NYC, "5bgh-vtsn", ("geom", "the_geom")),
    "meters":          (NYC, "693u-uax6", ("geom", "location")),
    "bus_shelters":    (NYC, "t4f2-8md7", ("geom", "location1")),
    "bike_racks":      (NYC, "592z-n7dk", ("geom", "the_geom")),
    "seating":         (NYC, "esmy-s8q5", ("geom", "the_geom")),
    "linknyc":         (NYC, "s4kf-3yrf", ("latlon", "latitude", "longitude")),
    "dining":          (NYC, "fpeh-f7ci", ("geom", "location")),      # Dining Out NYC
    "signs":           (NYC, "nfid-uabd", ("xy", "sign_x_coord", "sign_y_coord")),
    "subway":          (NYS, "i9wp-a4ja", ("geom", "entrance_georeference")),  # MTA entrances/exits
    "historic":        (NYC, "skyk-mpzq", ("geom", "the_geom")),      # LPC historic districts
    "centerline":      (NYC, "inkn-q76z", ("geom", "the_geom")),      # CSCL street centerline: direction, lanes
}
# Only these columns of a layer (the rest are large and unused).
SELECT = {
    "centerline": "the_geom,physicalid,full_street_name,trafdir,number_travel_lanes,number_park_lanes,"
                  "bike_lane,bike_trafdir,streetwidth,rw_type,segment_type",
}
# Planimetric 2022 roadbed (ArcGIS, not on Socrata): intersection polygons, in EPSG:2263.
# The layer's driveway class (350030) has no features in this window (checked 12-21).
ROADBED = "https://services6.arcgis.com/yG5s3afENB5iO9fj/ArcGIS/rest/services/Roadbed_2022/FeatureServer/20/query"


def where(f):
    if f[0] == "geom":
        return f"intersects({f[1]}, '{POLY}')"
    if f[0] == "latlon":
        return f"{f[1]} between {S} and {N} and {f[2]} between {W} and {E}"
    return f"{f[1]} between {X0} and {X1} and {f[2]} between {Y0} and {Y1}"


def main():
    os.makedirs(OUT, exist_ok=True)
    log = []
    total = 0
    for name, (portal, ds, f) in LAYERS.items():
        fmt = "json" if f[0] == "xy" else "geojson"
        path = os.path.join(OUT, f"{name}.{fmt}")
        if os.path.exists(path):
            print(f"skip  {name} (exists)")
            continue
        params = {"$where": where(f), "$limit": 50000}
        if name in SELECT:
            params["$select"] = SELECT[name]
        r = requests.get(f"{portal}/resource/{ds}.{fmt}", params=params, timeout=300)
        r.raise_for_status()
        data = r.json()
        n = len(data["features"]) if fmt == "geojson" else len(data)
        with open(path, "w") as fh:
            fh.write(r.text)
        total += len(r.content)
        line = f"{name:16s} {ds}  {n:5d} features  {len(r.content) / 1e3:7.1f} KB  {r.url}"
        print(line)
        log.append(line)
    path = os.path.join(OUT, "intersections.geojson")
    if os.path.exists(path):
        print("skip  intersections (exists)")
    else:
        r = requests.post(ROADBED, data={
            "where": "SUB_FEATURE_CODE=350010", "geometry": f"{X0},{Y0},{X1},{Y1}",
            "geometryType": "esriGeometryEnvelope", "inSR": 2263, "outSR": 2263,
            "outFields": "SUB_FEATURE_CODE", "f": "geojson"}, timeout=300)
        r.raise_for_status()
        with open(path, "w") as fh:
            fh.write(r.text)
        total += len(r.content)
        line = f"intersections    Roadbed_2022  {len(r.json()['features']):5d} features  {len(r.content) / 1e3:7.1f} KB  {ROADBED}"
        print(line)
        log.append(line)
    stamp = datetime.datetime.now().isoformat(timespec="seconds")
    with open(os.path.join(OUT, "fetch_log.txt"), "a") as fh:
        fh.write(f"# {stamp}  site {SITE}  bbox {W},{S},{E},{N}\n" + "\n".join(log) + "\n")
    print(f"done: {total / 1e6:.2f} MB new -> {OUT}")


if __name__ == "__main__":
    sys.exit(main())
