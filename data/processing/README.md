# data/processing

Scripts that turn `data/original/` into `data/production/`. Run from the repo root with `.venv/bin/python`.

| Script | What it does | Output |
|---|---|---|
| `01_site_candidates.py` | Measures sidewalk widths (curb to property line) from the Planimetric sidewalk polygons and scores 800 ft windows between Canal and 14th St for width mix, ground-floor retail, and street objects. | `data/temp/site_candidates/` |
| `02_candidate_maps.py` | Maps the shortlisted windows. | `data/temp/site_candidates/candidates.png` |
| `03_fetch_site.py` | Downloads the raw layers for the chosen site (about 2.5 MB). | `data/original/site/broadway-e13/` |
| `04_build_site.py` | Clips, simplifies, and recenters the layers; joins MapPLUTO lots and sidewalk-café licenses; measures widths; gives point objects a size and curb-aligned rotation. | `data/production/site/broadway-e13.json`, check image in `data/temp/site_build/` |

## Site

Broadway / E 13 St (chosen 2026-12-19): window x 986462–987262, y 206027–206827 (EPSG:2263, ft), plus a 350 ft buffer.

## Assumptions

- Sidewalk width = 2 × distance to the polygon edge along the centerline, on a 1 ft raster, minus half a cell; accurate to about ±1 ft. Meli Harvey's finished widths dataset isn't published as a file, so this is a simpler version of her method.
- A 2×2-block window is about 800 ft square.
- The site buffer of 350 ft is about one block.
- Site JSON coordinates are feet from the center of the site window (x east, y north), rounded to 0.1 ft; geometry simplified at 0.25 ft.
- Width points are the centerline cells averaged into 2 ft cells; widths over 60 ft (plazas, corners) are capped at 60.
- Point objects are drawn as boxes. Their sizes are typical values, not measured; the long side follows the nearest curb:

| Object | Along curb × across × height (ft) |
|---|---|
| Hydrant | 1.5 × 1.5 × 2.5 |
| Tree pit | 10 × 5 × 0.3 (DOT standard 5×10) |
| Parking meter | 1.5 × 1 × 5.5 |
| Bus shelter | 14 × 5 × 8 |
| Bike rack (U, hoop) | 2.5 × 0.25 × 3 |
| Bike rack (wave) | 9 × 1 × 3 |
| Bike corral | 20 × 6 × 3 |
| Bench | 6 × 2 × 1.5 |
| Leaning bar | 6 × 1 × 3.5 |
| LinkNYC kiosk | 3 × 1 × 9.5 |
| Subway stair | 15 × 6 × 3.5 (real orientation unknown) |
| Subway entrance in a building | 4 × 4 × 0.2 marker |

## Left out

- **Sign poles.** In this extract the sign coordinates sit a median of about 15 ft into the roadway; they appear to be placed along the street centerline rather than at the pole. They are listed in the general warnings instead.
- **Park planting spaces** (36) and retired tree records. Living trees are attached to their street tree pit.
- **Historic districts.** None intersect the site.
- One sidewalk-café license (BBL 1005690028) has no MapPLUTO lot.

## Sources

Dataset IDs, row counts, and query URLs for each download are written to `fetch_log.txt` next to the data. MapPLUTO 26v2 is read from the local copy in `../pluto-embeddings/data/original/`.
