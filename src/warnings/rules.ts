// Object-level warnings: approval risks tied to one planter. Values are from the DOT Permanent
// Planter Guidelines (2019), as summarized in the vault's Planter Constraints note (§1 size,
// §3 siting, §4 spacing). The siting rules that decide where a planter can go at all (sidewalk
// width, clear path, setback, object clearances, grouping) are not warnings any more: they shape
// the grid you draw on (src/site/zone.ts, decision 12-19).
import { boxCorners, distToPolys, fromFrame, inPoly, MODULE, polyDist, sidewalkDepth } from '../site/geom'
import { lineById } from '../site/lines'
import { SUB } from '../site/zone'
import { site } from '../site/site'
import type { XY } from '../site/types'
import { cellList, cells, irregular, planterSize, type Planter } from '../state/useDesignStore'

export interface Warning {
  key: string
  text: string
}

const TREE = 5 // ft from a living tree's trunk
const NEAR = 40 // ft, only trees this close are checked

const ft = (v: number) => (Math.round(v * 10) / 10).toString()

/** Sidewalk width at the planter: the narrowest of its cell columns, curb to building line. */
export function planterWidth(p: Planter) {
  const L = lineById(p.line)
  return Math.min(...Array.from({ length: p.n }, (_, i) => sidewalkDepth(L, L.s0 + p.k * SUB + (i + 0.5) * MODULE)))
}

export function planterWarnings(p: Planter): Warning[] {
  const out: Warning[] = []
  const L = lineById(p.line)
  // each cell's square, site feet (an L leaves out its notch)
  const squares = cellList(p).map(([i, j]) =>
    [[0, 0], [1, 0], [1, 1], [0, 1]].map(([a, b]) => fromFrame(L, L.s0 + p.k * SUB + (i + a) * MODULE, p.r * SUB + (j + b) * MODULE)),
  )
  const cs = cells(p)
  const mid: XY = [cs.reduce((a, c) => a + c.c[0], 0) / cs.length, cs.reduce((a, c) => a + c.c[1], 0) / cs.length]
  const { along, across } = planterSize(p)

  // Size (§1; widths over 5 ft go to custom approval, decision 12-18; 15 ft is the drag limit).
  // Measured on the outer rectangle, also for an L, S or T (Adam, 12-21).
  if (irregular(p)) out.push({ key: 'shape', text: `Not a rectangle: DOT's guidelines don't cover other shapes, so custom approval.` })
  if (across > 5) out.push({ key: 'wide', text: `${across} ft across: over DOT's 5 ft maximum, so custom approval.` })
  if (along < 6) out.push({ key: 'short', text: `${along} ft long: under DOT's 6 ft minimum length (54 cf minimum volume).` })
  else if (along > 10) out.push({ key: 'long', text: `${along} ft long: over the 10 ft in DOT's size range (p.10); p.15 allows 15 ft as one structure.` })

  // Uplight (12-21): DOT's planter guidelines don't address lighting.
  if (p.light) out.push({ key: 'light', text: 'Uplight: needs power run to the planter, and lighting is not covered by DOT’s planter guidelines, so expect extra review.' })

  // Along the building (p.13): doors and cellar doors are only known where the user marked them.
  if (p.side === 'bldg')
    out.push({ key: 'doors', text: 'Along the building: keep 5 ft from a main entrance and 3 ft from cellar doors. Only doors you have marked are checked.' })

  // Street trees (§4): the grid keeps 3 ft from the pit; the trunk needs 5 ft.
  for (const o of site.objects) {
    if (o.type !== 'tree_pit' || !o.attrs.species || Math.hypot(o.x - mid[0], o.y - mid[1]) > NEAR + along) continue
    const trunk = boxCorners(o.x, o.y, o.rot, 1, 1)
    const dt = Math.min(...squares.map((sq) => polyDist(sq, trunk)))
    if (dt < TREE) out.push({ key: `tree:${o.id}`, text: `Street tree: ${ft(dt)} ft from the trunk; needs ${TREE} ft.` })
  }

  // Lot it fronts (sidewalk café licenses are known by lot, not by footprint)
  let lot: { bbl: string; d: number } | null = null
  for (const l of site.lotShapes) {
    const d = distToPolys(mid, l.polys)
    if (!lot || d < lot.d) lot = { bbl: l.bbl, d }
  }
  const info = lot && lot.d < 30 ? site.lots[lot.bbl] : undefined
  if (info?.dining)
    out.push({
      key: 'cafe',
      text: `Fronts ${info.address ?? 'a lot'} (${info.dining.join(', ').toLowerCase()} café license). Needs 15 ft from the café; its extent isn't mapped.`,
    })

  // Historic district (none intersect this site; kept for other sites)
  if (site.historic.some((h) => inPoly(mid, h))) out.push({ key: 'hist', text: 'In an LPC historic district: needs LPC review.' })

  return out
}
