# Style guide

The configurator borrows its look from `../pluto-embeddings/web/src/app.css`, which takes its chrome from the smt-fa2026 sandboxes. The component layout follows the Kallax configurator (`adamvosburgh/kallax-configurator`): a 3D canvas with panels over it and a hover card. Tokens live in `src/styles.css`.

## Principles

- **Neutral chrome.** Everything is grayscale, so only data and warnings carry color.
- **One accent.** Warnings use `--warn` (#d7301f) and nothing else does. The same red marks sidewalks under 12.5 ft in the width layer, because that is also a "no planter" condition.
- **Data colors.** The sidewalk-width layer uses red (#d7301f, under 12.5 ft), orange (#f4a259, 12.5–15 ft), and blue (#2166ac, 15 ft and over), as in the site-selection maps.

## Type and chrome

| Element | Rule |
|---|---|
| Font | Roboto Mono, 13px base |
| Stage | white (#ffffff), as in the reference street axon |
| Panel | white at 0.96 opacity, 1px black rule, square corners, padding 0.9rem 1rem |
| Section label (`h4`) | 0.65rem, bold, lowercase, letter-spacing 0.06em |
| Button | 1px #ccc border, gray text; black border and text on hover |
| Segmented control (`.seg`) | one bordered strip; the chosen button is black with white text |
| Hover card (`.tip`) | white, 1px black rule, 0.62rem; bold title over a hairline |
| Notes | 0.68rem, #666 |

## Layout

| Place | What |
|---|---|
| Top left | General risks: a badge ("⚠ 12 general risks") that opens a list of risks no location check can settle |
| Top right | Controls panel (site, tool, layers, planter list), with the selected planter's card under it |
| Over each planter | A red marker with its count of object-level warnings; click to open the card |
| Bottom right (dev only) | Comment tool list and toggle |

## 3D scene

Orthographic axonometric view, after Adam's reference street axon (2026-12-19): the street right-of-way is the subject, pale on white, one accent.
- **Framing:** opens on one property's street frontage (about 110 ft across or 2.2× the frontage), from the street side, turned 40° to look along the street, 35° down. Later an address search sets the property.
- **Crop:** the scene is cut to a corridor 250 ft each way along the street and 25 ft past each property line. Buildings are cut at 12 ft.
- **Colors:** roadway #ebebe8; sidewalks and lots white, with property lines #c9c9c5; buildings #f1f1ef with #a3a39f edges; street objects #8a8a86. Ground surfaces are flat (unlit); buildings and objects are lit. Planters are white with black edges; the selected planter is black with white edges.
