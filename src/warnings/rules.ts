// Object-level warnings: approval risks tied to where one planter sits.
// Values are from the DOT Permanent Planter Guidelines (2019), as summarized in the vault's
// Planter Constraints note (§1 size, §2 clear path, §3 siting, §4 spacing, §5 grouping).
import { boxCorners, distToPolys, inPoly, onSidewalk, polyDist, widthAt, MODULE, SETBACK } from '../site/geom'
import { site } from '../site/site'
import type { XY } from '../site/types'
import { cells, outline, planterSize, type Planter } from '../state/useDesignStore'

export interface Warning {
  key: string
  text: string
}

// Min distance from a planter, ft (Constraints §4). Bike corrals sit in the parking lane and
// subway entrances inside buildings are left to the general list.
const CLEARANCE: Record<string, number> = {
  hydrant: 10,
  bus_shelter: 15, // DOT: the bus stop's entire length; only the shelter is mapped
  subway_stair: 15, // open side; 5 ft at the closed end and sides. Orientation not in the data.
  bike_rack: 8,
  bike_wave: 8,
  bench: 5,
  leaning_bar: 5,
  linknyc: 5,
  meter: 4,
  tree_pit: 3, // edge of tree pit; a living tree also needs 5 ft (below)
}
const TREE = 5
const NEAR = 40 // ft, only objects this close are checked

const ft = (v: number) => (Math.round(v * 10) / 10).toString()

/** Sidewalk width under the planter: the narrowest reading among its cells. */
export const planterWidth = (p: Planter) => Math.min(...cells(p).map((c) => widthAt(c.c)))

export function planterWarnings(p: Planter, all: Planter[]): Warning[] {
  const out: Warning[] = []
  const shape = outline(p)
  const cs = cells(p)
  const mid: XY = [cs.reduce((a, c) => a + c.c[0], 0) / cs.length, cs.reduce((a, c) => a + c.c[1], 0) / cs.length]
  const { along, across } = planterSize(p)
  const W = planterWidth(p)

  // Where it sits
  if (cs.some((c) => !onSidewalk(c.c))) out.push({ key: 'off', text: 'Part of the planter is off the sidewalk.' })
  if (p.j0 < 0) out.push({ key: 'setback', text: 'Within 18 in. of the curb (DOT minimum setback).' })
  if (W < 12.5) {
    out.push({ key: 'narrow', text: `Sidewalk is about ${ft(W)} ft wide. DOT allows planters only on sidewalks 12.5 ft or wider.` })
  } else {
    const need = Math.max(8, W / 2)
    const used = SETBACK + (p.j1 + 1) * MODULE // curb face to the planter's inner edge
    if (W - used < need)
      out.push({ key: 'clear', text: `Leaves about ${ft(W - used)} ft clear; this ${ft(W)} ft sidewalk needs ${ft(need)} ft (8 ft or half the width).` })
  }

  // Size (Constraints §1, §5; widths over 5 ft go to custom approval, decision 12-18)
  if (across > 5) out.push({ key: 'wide', text: `${across} ft across: over DOT's 5 ft maximum, so custom approval.` })
  if (along < 6) out.push({ key: 'short', text: `${along} ft long: under DOT's 6 ft minimum length (54 cf minimum volume).` })
  else if (along > 15) out.push({ key: 'long', text: `${along} ft long: over 15 ft, DOT's maximum for one unbroken structure.` })
  else if (along > 10) out.push({ key: 'long', text: `${along} ft long: over the 10 ft in DOT's size range (p.10); p.15 allows 15 ft as one structure.` })

  // Street objects (Constraints §4)
  for (const o of site.objects) {
    if (Math.hypot(o.x - mid[0], o.y - mid[1]) > NEAR + along) continue
    const t = site.objectTypes[o.type]
    const need = CLEARANCE[o.type]
    if (!t || need === undefined) continue
    const d = polyDist(shape, boxCorners(o.x, o.y, o.rot, t.l, t.w))
    if (d < need) out.push({ key: `obj:${o.id}`, text: `${t.label}: ${ft(d)} ft away; needs ${need} ft.` })
    if (o.type === 'tree_pit' && o.attrs.species) {
      const dt = polyDist(shape, boxCorners(o.x, o.y, o.rot, 1, 1))
      if (dt < TREE) out.push({ key: `tree:${o.id}`, text: `Street tree: ${ft(dt)} ft from the trunk; needs ${TREE} ft.` })
    }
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

  // Other planters (Constraints §5)
  for (const q of all) {
    if (q.id === p.id) continue
    const d = polyDist(shape, outline(q))
    if (d < 15) out.push({ key: `pl:${q.id}`, text: `${ft(d)} ft from ${q.id}. Groups need 15 ft between them, or must read as one group (30 ft max).` })
  }
  return out
}
