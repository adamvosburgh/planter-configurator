// The property the view is framed on. Later an address search sets it; for now it's a default.
import { inPoly, onSidewalk, widthAt } from './geom'
import { site } from './site'
import type { XY } from './types'

// 833 Broadway: mid-block, 23 ft frontage, 16 ft sidewalk with racks, LinkNYC, meter, tree pit.
export const DEFAULT_FOCUS = '1005640016'

export interface Focus {
  bbl: string
  address: string
  mid: XY // middle of the street frontage, on the property line
  u: XY // along the street
  n: XY // from the property into the street
  length: number // frontage length, ft
  sidewalk: number // sidewalk width in front, ft
  row: number // property line to the opposite property line, ft
}

const add = (a: XY, b: XY, k = 1): XY => [a[0] + b[0] * k, a[1] + b[1] * k]

/**
 * The lot's longest run of edges facing a sidewalk, and the street in front of it.
 * Known gap: a corner lot gets its longest side, which may not be the street of its address.
 */
export function focusOn(bbl: string): Focus | null {
  const shape = site.lotShapes.find((l) => l.bbl === bbl)
  if (!shape) return null
  const ring = shape.polys[0][0]
  const edges: { mid: XY; len: number; u: XY; n: XY }[] = []
  for (let i = 0; i < ring.length - 1; i++) {
    const [a, b] = [ring[i], ring[i + 1]]
    const len = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (len < 2) continue
    const u: XY = [(b[0] - a[0]) / len, (b[1] - a[1]) / len]
    const mid: XY = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
    for (const n of [[-u[1], u[0]], [u[1], -u[0]]] as XY[])
      // n points out of the lot onto a sidewalk
      if (onSidewalk(add(mid, n, 3)) && inPoly(add(mid, n, -3), shape.polys[0])) edges.push({ mid, len, u, n })
  }
  if (!edges.length) return null
  const main = edges.reduce((m, e) => (e.len > m.len ? e : m))
  const run = edges.filter((e) => e.n[0] * main.n[0] + e.n[1] * main.n[1] > 0.94) // within ~20 degrees
  const length = run.reduce((s, e) => s + e.len, 0)
  const mid: XY = [run.reduce((s, e) => s + e.mid[0] * e.len, 0) / length, run.reduce((s, e) => s + e.mid[1] * e.len, 0) / length]
  let row = 100 // [assumption] if no lot is found across the street
  for (let t = 6; t < 300; t += 2) {
    const p = add(mid, main.n, t)
    if (!onSidewalk(p) && site.lotShapes.some((l) => l.bbl !== bbl && l.polys.some((poly) => inPoly(p, poly)))) {
      row = t
      break
    }
  }
  return {
    bbl,
    address: site.lots[bbl]?.address ?? bbl,
    mid,
    u: main.u,
    n: main.n,
    length,
    sidewalk: widthAt(add(mid, main.n, 3)),
    row,
  }
}
