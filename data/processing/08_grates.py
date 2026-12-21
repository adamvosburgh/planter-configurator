"""Subway ventilation grates (and subway emergency exits) on the sidewalks of one site.

DOT wants planters 3 ft from a sidewalk grate (Permanent Planter Guidelines p.14). The grates
are not in the sidewalk polygons, so they come from NYC's 2022 planimetric Railroad Structure
layer (NYC OTI, ArcGIS FeatureServer), which has ventilation grates in the right of way.

Downloads the layer for the site box once (about 25 KB, Esri JSON in EPSG:2263 ft) to
data/original/site/broadway-e13/railroad_structure.json, then writes
data/production/site/broadway-e13-grates.json: {"grates": [ring, ...], "exits": [ring, ...]},
rings as [[x, y], ...] in site feet (same origin as the site JSON).

FEATURE_CODE 2470 = ventilation grate, 2485 = emergency exit [assumption: the layer doesn't name
its codes; matched to the order in its description and checked against the street, 12-21].

Run from the repo root:  .venv/bin/python data/processing/08_grates.py
"""
import json
import os

import requests

SITE = "broadway-e13"
W, S, E, N = -73.99328, 40.73121, -73.98787, 40.73533  # site box, as in 03_fetch_site.py
WINDOW = (986462, 206027, 987262, 206827)
OX, OY = (WINDOW[0] + WINDOW[2]) / 2, (WINDOW[1] + WINDOW[3]) / 2
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RAW = os.path.join(ROOT, "data", "original", "site", SITE, "railroad_structure.json")
OUT = os.path.join(ROOT, "data", "production", "site", f"{SITE}-grates.json")
URL = "https://services6.arcgis.com/yG5s3afENB5iO9fj/ArcGIS/rest/services/Railroad_Structure_2022/FeatureServer/18/query"
CODES = {2470: "grates", 2485: "exits"}


def main():
    if not os.path.exists(RAW):
        r = requests.get(URL, params={
            "where": "1=1", "geometry": f"{W},{S},{E},{N}", "geometryType": "esriGeometryEnvelope", "inSR": 4326,
            "spatialRel": "esriSpatialRelIntersects", "outFields": "*", "outSR": 2263, "f": "json"}, timeout=60)
        r.raise_for_status()
        with open(RAW, "w") as f:
            f.write(r.text)
    data = json.load(open(RAW))
    out = {k: [] for k in CODES.values()}
    for ft in data["features"]:
        key = CODES.get(ft["attributes"]["FEATURE_CODE"])
        if not key:
            continue
        for ring in ft["geometry"]["rings"]:
            out[key].append([[round(x - OX, 1), round(y - OY, 1)] for x, y in ring])
    with open(OUT, "w") as f:
        json.dump(out, f, separators=(",", ":"))
    print(f"{len(data['features'])} features; {len(out['grates'])} grate rings, {len(out['exits'])} exit rings -> {OUT}")


if __name__ == "__main__":
    main()
