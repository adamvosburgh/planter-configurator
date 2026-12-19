"""Phase 1 maps: one panel per candidate window, sidewalk centerlines colored by width.

Run after 01_site_candidates.py:  .venv/bin/python data/processing/02_candidate_maps.py
Out: data/temp/site_candidates/candidates.png
"""
import os

import geopandas as gpd
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
O = os.path.join(ROOT, "data", "temp", "site_candidates")
WIN = 800.0

# (label, window lower-left x, y in EPSG:2263) -- from windows.csv; SoHo is the reference case
CANDS = [
    ("A  Broadway / E 13 St", 986462, 206027),
    ("B  NoHo / Astor Pl", 985862, 204427),
    ("C  Hudson Sq / Varick", 982062, 204227),
    ("D  5 Ave / 14 St", 985462, 207027),
    ("E  Bowery / Delancey", 985662, 201227),
    ("ref  SoHo / Prince & Greene", 984238, 202904),
]
CLASSES = [(0, 12.5, "#d7301f", "< 12.5 ft (no planter)"),
           (12.5, 15, "#f4a259", "12.5-15 ft"),
           (15, 99, "#2166ac", ">= 15 ft")]

r = np.load(os.path.join(O, "ridge.npz"))
rx, ry, rw = r["x"], r["y"], r["w"]
lots = gpd.read_file(os.path.join(O, "lots.gpkg"))
side = gpd.read_file(os.path.join(O, "raw", "sidewalk.geojson")).to_crs(2263)
df = pd.read_csv(os.path.join(O, "windows.csv"))

plt.rcParams["font.family"] = "monospace"
fig, axs = plt.subplots(2, 3, figsize=(15, 10.6))
for ax, (lab, x, y) in zip(axs.flat, CANDS):
    pad = 150
    bx = (x - pad, x + WIN + pad, y - pad, y + WIN + pad)
    lots.cx[bx[0]:bx[1], bx[2]:bx[3]].plot(ax=ax, color=np.where(
        lots.cx[bx[0]:bx[1], bx[2]:bx[3]]["retail"], "#d9d9d9", "#f0f0f0"), edgecolor="white", lw=0.4)
    side.cx[bx[0]:bx[1], bx[2]:bx[3]].plot(ax=ax, color="#fafafa", edgecolor="#bbbbbb", lw=0.4)
    m = (rx > bx[0]) & (rx < bx[1]) & (ry > bx[2]) & (ry < bx[3])
    for lo, hi, c, _ in CLASSES:
        k = m & (rw >= lo) & (rw < hi)
        ax.scatter(rx[k], ry[k], s=1.5, c=c, lw=0)
    ax.add_patch(plt.Rectangle((x, y), WIN, WIN, fill=False, ec="black", lw=1))
    ax.set_xlim(bx[0], bx[1]); ax.set_ylim(bx[2], bx[3]); ax.set_aspect("equal"); ax.axis("off")
    inw = m & (rx >= x) & (rx < x + WIN) & (ry >= y) & (ry < y + WIN)
    w = rw[inw]
    ax.set_title(f"{lab}\n<12.5: {np.mean(w < 12.5):.0%}  12.5-15: {np.mean((w >= 12.5) & (w < 15)):.0%}  "
                 f">=15: {np.mean(w >= 15):.0%}", fontsize=9, loc="left")
handles = [plt.Line2D([], [], color=c, lw=3, label=l) for _, _, c, l in CLASSES]
handles.append(plt.Rectangle((0, 0), 1, 1, color="#d9d9d9", label="lot with ground-floor retail"))
fig.legend(handles=handles, loc="lower center", ncol=4, fontsize=9, frameon=False)
fig.suptitle("Candidate sites: sidewalk width (curb to property line), 800 ft windows", fontsize=11, x=0.01, ha="left")
fig.tight_layout(rect=(0, 0.04, 1, 0.97))
fig.savefig(os.path.join(O, "candidates.png"), dpi=110)
print(os.path.join(O, "candidates.png"))
