// Dimensions shown on the planter being drawn or the selected one (12-19): its length, the
// distance to the curb and to the building line, and the clear distance to the nearest street
// object or planter on each side along the curb.
import { cellList, hasCell, treeSpot, type Planter } from '../state/useDesignStore'
import { boxCorners, fromFrame, inInfill, MODULE, onSidewalk, sidewalkDepth, toFrame } from './geom'
import { lineById } from './lines'
import { grates, site } from './site'
import type { XY } from './types'
import { SOIL_TOP, soilCf, treeOf } from './tree'
import { CLEARANCE, SUB } from './zone'

/** The DOT rule a dim measures against: shown on hover, and the guideline page opens on click (comment 7). */
export interface Rule {
  need: string // what the rule asks for here
  text: string // the guideline's wording, as summarized in the vault's Planter Constraints note
  page: number
}

export interface Dim {
  key: string
  a: XY
  b: XY
  label: string
  rule?: Rule
  za?: number // ft above the sidewalk at a and b; default: just above the sidewalk
  zb?: number
  tick?: XY // tick direction in plan, for a vertical dim
  note?: boolean // a label only, no line
}

/** DOT Permanent Planter Guidelines (Aug 2019, updated). */
export const GUIDELINES_PDF =
  'https://www.nycstreetdesign.info/sites/default/files/2020-02/Permanent%20Planter%20Guidelines_Updated_August2019_web_0.pdf'

// Spacing rules by object type (§4, p.14). Wording follows the Constraints note's table.
const SPACING: Record<string, string> = {
  hydrant: 'Fire hydrant / standpipe: 10 ft.',
  bus_shelter: 'Bus stop: 15 ft, along its entire length. Only the shelter is mapped.',
  subway_stair: 'Subway entrance: 15 ft on the open side, 5 ft at the closed end or side. Which side is open is not in the data.',
  bike_rack: 'Bicycle rack (parallel to the curb): 8 ft.',
  bike_wave: 'Bicycle rack (parallel to the curb): 8 ft.',
  bench: 'Bench: 5 ft.',
  leaning_bar: 'Other legal street furniture: 5 ft.',
  linknyc: 'LinkNYC kiosk: 5 ft.',
  meter: 'Parking meter: 4 ft.',
  tree_pit: 'Edge of tree pit: 3 ft. A living street tree also needs 5 ft from the trunk.',
}

const LOOK = 40 // ft along the curb to look for a neighbor on each side
const OFF = 1.2 // ft the length dimension sits off the planter, on the building side

/** 9.5 -> 9'-6" */
export function feetInches(v: number) {
  let ft = Math.floor(v + 1e-6)
  let inch = Math.round((v - ft) * 12)
  if (inch === 12) {
    ft += 1
    inch = 0
  }
  return `${ft}'-${inch}"`
}

export function dimsOf(p: Planter, others: Planter[]): Dim[] {
  const L = lineById(p.line)
  const s0 = L.s0 + p.k * SUB
  const s1 = s0 + p.n * MODULE
  const ta = p.r * SUB
  const tb = ta + p.m * MODULE
  const tm = (ta + tb) / 2
  // The across dimensions run through the first cell on that side (an L may not have one in its first column).
  const sxAt = (j: number) => s0 + (Math.max(0, Array.from({ length: p.n }, (_, i) => i).findIndex((i) => hasCell(p, i, j))) + 0.5) * MODULE
  const sx = sxAt(0) // curb side
  const sxb = sxAt(p.m - 1) // building side
  const F = (s: number, t: number) => fromFrame(L, s, t)
  const bldg = p.side === 'bldg'
  const W = sidewalkDepth(L, sx) // curb to building line here, as the zone measures it
  const clearRule: Rule = {
    need: `At least ${feetInches(Math.max(8, W / 2))} clear (sidewalk ${feetInches(W)})`,
    text: '8 ft or 50% of the sidewalk width, whichever is greater, must remain clear.',
    page: 11,
  }
  const lo = bldg ? ta - OFF : tb + OFF // the length dim sits on the open side
  const out: Dim[] = [
    {
      key: 'len',
      a: F(s0, lo),
      b: F(s1, lo),
      label: feetInches(s1 - s0),
      rule: { need: '6 to 10 ft long', text: 'Proposed size: 3–5 ft wide, 6–10 ft long, min 54 cf. A unitary structure can run to 15 ft (p.15).', page: 10 },
    },
    {
      key: 'curb',
      a: F(sx, 0),
      b: F(sx, ta),
      label: feetInches(ta),
      // Along the building the clear path is on the curb side (p.13).
      rule: bldg ? clearRule : { need: 'At least 1\'-6" from the curb', text: 'Curb setback: min 18 in. to the face of the curb.', page: 10 },
    },
  ]

  // Soil and the tree (12-21): the soil on the soil, tree height from the sidewalk at the crown's
  // edge, crown width just over the crown, both along the curb through the tree.
  const [tx, ty] = treeSpot(p)
  const sm = s0 + tx
  const tt = ta + ty
  const tree = treeOf(p)
  const top = SOIL_TOP + tree.clear + tree.crown
  const R = tree.spread / 2
  // the soil note sits on a cell: a quarter along the middle, or an L's first cell if that is its notch
  let soil: [number, number] = [s0 + Math.min(MODULE, (s1 - s0) / 4), tm]
  if (!hasCell(p, Math.floor((soil[0] - s0) / MODULE), Math.floor((soil[1] - ta) / MODULE))) {
    const [i, j] = cellList(p)[0]
    soil = [s0 + (i + 0.5) * MODULE, ta + (j + 0.5) * MODULE]
  }
  out.push({ key: 'soil', a: F(...soil), b: F(...soil), za: SOIL_TOP, zb: SOIL_TOP, label: `${soilCf(p)} cf soil`, note: true })
  out.push({ key: 'treeH', a: F(sm + R + 0.6, tt), b: F(sm + R + 0.6, tt), za: 0, zb: top, tick: L.u, label: feetInches(top) })
  out.push({ key: 'crown', a: F(sm - R, tt), b: F(sm + R, tt), za: top + 0.6, zb: top + 0.6, label: feetInches(tree.spread) })

  // Building line: walk out from the planter until the sidewalk ends.
  let t = tb
  while (t < tb + 40 && (onSidewalk(F(sxb, t + 0.25)) || inInfill(F(sxb, t + 0.25)))) t += 0.25
  if (t > tb + 0.01) out.push({ key: 'bldg', a: F(sxb, tb), b: F(sxb, t), label: feetInches(t - tb), rule: bldg ? undefined : clearRule })

  // Nearest neighbor each way along the curb, among objects on this sidewalk and planters on this line.
  const spans: [number, number, string][] = [] // s range and what it is: an object type or 'planter'
  for (const o of site.objects) {
    const ty = site.objectTypes[o.type]
    if (!ty || Math.hypot(o.x - (F(s0, tm)[0] + F(s1, tm)[0]) / 2, o.y - (F(s0, tm)[1] + F(s1, tm)[1]) / 2) > LOOK + p.n * MODULE) continue
    const fc = boxCorners(o.x, o.y, o.rot, ty.l, ty.w).map((q) => toFrame(L, q))
    const ts = fc.map((q) => q[1])
    if (Math.max(...ts) < 0 || Math.min(...ts) > t) continue // in the roadway, or past the building line
    if (Math.max(...ts) < ta || Math.min(...ts) > tb) continue // not in line with the planter (12-21: e.g. a meter at the curb, for a planter along the building)
    const ss = fc.map((q) => q[0])
    spans.push([Math.min(...ss), Math.max(...ss), o.type])
  }
  for (const ring of grates.grates) {
    const fr = ring.map((q) => toFrame(L, q))
    const ts = fr.map((q) => q[1])
    if (Math.max(...ts) < ta || Math.min(...ts) > tb) continue // not in line with the planter
    const ss = fr.map((q) => q[0])
    if (Math.min(...ss) > s1 + LOOK || Math.max(...ss) < s0 - LOOK) continue
    spans.push([Math.min(...ss), Math.max(...ss), 'grate'])
  }
  for (const q of others) if (q.line === p.line && q.side === p.side && q.id !== p.id) spans.push([L.s0 + q.k * SUB, L.s0 + q.k * SUB + q.n * MODULE, 'planter'])
  let right = Infinity
  let left = -Infinity
  let rightType = ''
  let leftType = ''
  for (const [a, b, type] of spans) {
    if (a >= s1 && a < right) [right, rightType] = [a, type]
    if (b <= s0 && b > left) [left, leftType] = [b, type]
  }
  if (right - s1 <= LOOK) out.push({ key: 'right', a: F(s1, tm), b: F(right, tm), label: feetInches(right - s1), rule: spacingRule(rightType, right - s1) })
  if (s0 - left <= LOOK) out.push({ key: 'left', a: F(left, tm), b: F(s0, tm), label: feetInches(s0 - left), rule: spacingRule(leftType, s0 - left) })
  return out
}

/** The spacing rule for the neighbor a side dim runs to. */
function spacingRule(type: string, gap: number): Rule | undefined {
  if (type === 'planter') {
    // Pieces closer than 15 ft form a group [interpretation, 12-19], as in the zone.
    return gap < 15
      ? { need: 'At least 3 ft (same group)', text: 'Grouped planters may sit 3 ft apart; a group runs at most 30 ft.', page: 15 }
      : { need: 'At least 15 ft (separate groups)', text: 'Groupings and unitary structures: min 15 ft apart.', page: 15 }
  }
  if (type === 'grate') return { need: 'At least 3 ft from the grate', text: 'Sidewalk grate: 3 ft.', page: 14 }
  const text = SPACING[type]
  if (!text) return undefined
  const label = site.objectTypes[type]?.label ?? type
  return { need: `At least ${CLEARANCE[type]} ft from the ${label}`, text, page: 14 }
}
