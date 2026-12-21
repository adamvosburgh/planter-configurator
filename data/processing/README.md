# data/processing

Scripts that turn `data/original/` into `data/production/`. Run from the repo root with `.venv/bin/python`.

They run locally only: `data/original/`, the MapPLUTO copy and the Rhino model aren't in the repo. Commit what they write to `data/production/`; a push to `main` then builds the site and deploys it to planters.adamvosburgh.com (`.github/workflows/deploy.yml`, Vite build only).

| Script | What it does | Output |
|---|---|---|
| `01_site_candidates.py` | Measures sidewalk widths (curb to property line) from the Planimetric sidewalk polygons and scores 800 ft windows between Canal and 14th St for width mix, ground-floor retail, and street objects. | `data/temp/site_candidates/` |
| `02_candidate_maps.py` | Maps the shortlisted windows. | `data/temp/site_candidates/candidates.png` |
| `03_fetch_site.py` | Downloads the raw layers for the chosen site (about 2.5 MB; centerline and roadbed intersections added 12-21). | `data/original/site/broadway-e13/` |
| `04_build_site.py` | Clips, simplifies, and recenters the layers; joins MapPLUTO lots and sidewalk-café licenses; measures widths; gives point objects a size and curb-aligned rotation; moves hydrants and meters to set curb offsets; adds the sidewalk–lot infill. | `data/production/site/broadway-e13.json`, check image in `data/temp/site_build/` |
| `05_export_modules.py` | Exports the six Option C parts from the Rhino model's saved render meshes (read only; the file can stay open in Rhino). | `data/production/models/optionC.glb` |
| `06_parking_signs.py` | Keeps the DOT parking signs that mean no parked car on a weekday at 1 PM (no stopping/standing/parking in force, hotel loading, bus stops). | `data/production/site/broadway-e13-signs.json` |
| `07_street_markings.py` | Lays out road markings from the street centerline (direction, lane counts) and the curbs: crosswalks, stop bars, lane lines, double yellow on two-way streets, direction arrows. | `data/production/site/broadway-e13-streets.json` |
| `08_grates.py` | Downloads the 2022 planimetric Railroad Structure layer for the site (about 34 KB, once) and keeps the subway ventilation grates and emergency exits [assumption: codes 2470 and 2485]. | `data/original/site/broadway-e13/railroad_structure.json`, `data/production/site/broadway-e13-grates.json` |
| `09_bus_stops.py` | Bus stop zones from the DOT bus-stop signs (SP-477; Access-A-Ride left out): each runs along the curb from the start of its block, in the bus's direction of travel (centerline trafdir), to its last sign; also the sign positions, for drawing the poles. Local data only. | `data/production/site/broadway-e13-bus.json` |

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

- **Hydrants and meters are moved to the curb** (12-21): in the source data hydrants sit about 8 ft in from the curb (median of 79) and meters on the curb line itself. Hydrants are moved to 2 ft and meters to 1.5 ft from the curb, keeping their position along it. One hydrant that was 34 ft from any curb moved 32 ft.
- **Infill:** gaps of up to about 8 ft between the sidewalk polygons and MapPLUTO lots (closing at 4 ft) are filled at sidewalk level and count as "behind the building line". Pieces touching a curb are left out.
- **Road markings** (07) are laid out by rule, not surveyed: 8 ft parking lanes (with one parking lane, on the right-hand curb), travel lanes splitting the rest evenly, crosswalks 12 ft wide starting 4 ft past the cross street's curb line, stop bars 4 ft before them, arrows 20 ft before the stop bar. Bike lanes are not drawn: the centerline gives their class but not their side.

## Left out

- **Pedestrian ramps** (DOT `ufzp-rrqu`): tried 12-21 and dropped the same day; the drawn crosswalks already show where the curb cuts are.
- **Driveways.** The Planimetric 2022 roadbed layer has a driveway class, but it has no features in this window (checked 12-21).

- **Sign poles.** In this extract the sign coordinates sit a median of about 15 ft into the roadway; they appear to be placed along the street centerline rather than at the pole. They are listed in the general warnings instead.
- **Park planting spaces** (36) and retired tree records. Living trees are attached to their street tree pit.
- **Historic districts.** None intersect the site.
- One sidewalk-café license (BBL 1005690028) has no MapPLUTO lot.

## Sources

Dataset IDs, row counts, and query URLs for each download are written to `fetch_log.txt` next to the data. MapPLUTO 26v2 is read from the local copy in `../pluto-embeddings/data/original/`.
