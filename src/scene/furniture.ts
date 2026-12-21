// Low-poly street furniture, built in code (12-19). One geometry per object type, in local feet:
// x along the curb, y up from the sidewalk, +z toward the street. Sizes follow the object types
// in the site data (data/processing/README.md); the shapes are generic [assumption], enough to
// read at street scale. Light poles aren't in the data yet, so there's no model for them here.
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

type G = THREE.BufferGeometry

const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0): G => new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z)
const cyl = (r: number, h: number, x = 0, y = 0, z = 0, r2 = r): G => new THREE.CylinderGeometry(r2, r, h, 8).translate(x, y + h / 2, z)
const merge = (gs: G[]) => mergeGeometries(gs.map((g) => g.toNonIndexed()))!

/**
 * NYC's standard bike rack (the "Hoop", 2008 CityRacks competition): a steel ring on a short post
 * with a crossbar through its middle, in the x-y plane. ~3 ft tall [assumption: proportions by eye].
 */
function circleRack(x = 0, z = 0): G[] {
  const r = 1.1
  const y = 0.75 + r
  return [
    cyl(0.1, 0.75, x, 0, z),
    new THREE.TorusGeometry(r, 0.08, 6, 24).translate(x, y, z),
    new THREE.CylinderGeometry(0.07, 0.07, 2 * r, 6).rotateZ(Math.PI / 2).translate(x, y, z),
  ]
}

/** Inverted-U hoop, w wide and h tall, in the x-y plane, centered at x. */
function hoop(w: number, h: number, x = 0, z = 0, tube = 0.1): G[] {
  const r = w / 2
  return [
    cyl(tube, h - r, x - r, 0, z),
    cyl(tube, h - r, x + r, 0, z),
    new THREE.TorusGeometry(r, tube, 4, 8, Math.PI).translate(x, h - r, z),
  ]
}

function hydrant() {
  return merge([
    cyl(0.45, 0.2),
    cyl(0.33, 1.9, 0, 0.2),
    cyl(0.38, 0.15, 0, 2.1),
    cyl(0.33, 0.3, 0, 2.25, 0, 0.08),
    new THREE.CylinderGeometry(0.13, 0.13, 1.1, 8).rotateZ(Math.PI / 2).translate(0, 1.6, 0),
    new THREE.CylinderGeometry(0.17, 0.17, 0.5, 8).rotateX(Math.PI / 2).translate(0, 1.4, 0.3),
  ])
}

const BUILD: Record<string, () => G> = {
  hydrant,
  // Muni-meter: a pay box on a post, facing the sidewalk, with its sign on a taller pole behind
  meter: () =>
    merge([
      box(0.7, 0.1, 0.6),
      box(0.35, 2.9, 0.3, 0, 0.1),
      box(1.0, 1.4, 0.75, 0, 3.0),
      new THREE.CylinderGeometry(0.5, 0.5, 1.0, 12).rotateZ(Math.PI / 2).scale(1, 0.5, 0.75).translate(0, 4.4, 0), // rounded top
      box(0.6, 0.5, 0.06, 0, 3.55, -0.4), // screen and keypad, on the sidewalk side
      cyl(0.06, 7.2, 0, 0, 0.3),
      box(1.2, 0.9, 0.05, 0, 6.3, 0.3),
    ]),
  linknyc: () => merge([box(2.9, 0.5, 0.9), box(2.6, 9, 0.7, 0, 0.5)]),
  bike_rack: () => merge(circleRack()),
  bike_wave: () => merge([0, 1, 2, 3].flatMap((i) => hoop(1.8, 3, -3.3 + i * 2.2))),
  bike_corral: () => merge([0, 1, 2, 3, 4, 5, 6].flatMap((i) => circleRack().map((g) => g.rotateY(Math.PI / 2).translate(-8.4 + i * 2.8, 0, 0)))),
  // Backless benches (the seating data's model names them), and CityBench with a back on the building side [assumption]
  bench_backless: () => merge([box(6, 0.15, 1.5, 0, 1.3), box(0.2, 1.3, 1.4, -2.5), box(0.2, 1.3, 1.4, 2.5)]),
  bench: () => merge([box(6, 0.15, 1.5, 0, 1.3), box(6, 1.2, 0.15, 0, 1.45, -0.7), box(0.2, 1.3, 1.4, -2.5), box(0.2, 1.3, 1.4, 2.5)]),
  leaning_bar: () => merge([box(6, 0.15, 0.6, 0, 3.35), cyl(0.12, 3.35, -2.5), cyl(0.12, 3.35, 2.5)]),
  // Pit with a low edge; the living tree's trunk and canopy are drawn separately
  tree_pit: () => merge([box(10, 0.3, 0.3, 0, 0, 2.35), box(10, 0.3, 0.3, 0, 0, -2.35), box(0.3, 0.3, 4.4, 4.85), box(0.3, 0.3, 4.4, -4.85), box(9.4, 0.05, 4.4)]),
  // Roof, posts, a back panel on the building side and an ad panel at one end [assumption]
  bus_shelter: () =>
    merge([
      box(14, 0.3, 5, 0, 7.7),
      ...[-6.8, 6.8].flatMap((x) => [cyl(0.12, 7.7, x, 0, 2.3), cyl(0.12, 7.7, x, 0, -2.3)]),
      box(13.4, 6, 0.08, 0, 1.2, -2.35),
      box(0.3, 7, 4.4, 6.8, 0.4),
    ]),
  // Walls on three sides of the stair opening; which end is open isn't in the data
  subway_stair: () => merge([box(15, 3.5, 0.5, 0, 0, 2.75), box(15, 3.5, 0.5, 0, 0, -2.75), box(0.5, 3.5, 6, -7.25)]),
  subway_easement: () => box(4, 0.2, 4),
}

/** Geometry for an object type; a plain box of the type's size if there is no model. */
export function furnitureGeometry(type: string, size: { l: number; w: number; h: number }): G {
  return BUILD[type]?.() ?? box(size.l, size.h, size.w)
}
