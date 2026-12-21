// Dimensions shown on the planter being drawn or the selected one (12-19): its length, the
// distance to the curb and to the building line, and the clear distance to the nearest street
// object or planter on each side along the curb.
import type { Planter } from '../state/useDesignStore'
import { boxCorners, fromFrame, MODULE, onSidewalk, toFrame } from './geom'
import { lineById } from './lines'
import { site } from './site'
import type { XY } from './types'
import { SUB } from './zone'

export interface Dim {
  key: string
  a: XY
  b: XY
  label: string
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
  const sx = s0 + MODULE / 2 // the across dimensions run through the first cell
  const F = (s: number, t: number) => fromFrame(L, s, t)
  const out: Dim[] = [
    { key: 'len', a: F(s0, tb + OFF), b: F(s1, tb + OFF), label: feetInches(s1 - s0) },
    { key: 'curb', a: F(sx, 0), b: F(sx, ta), label: feetInches(ta) },
  ]

  // Building line: walk out from the planter until the sidewalk ends.
  let t = tb
  while (t < tb + 40 && onSidewalk(F(sx, t + 0.25))) t += 0.25
  if (t > tb) out.push({ key: 'bldg', a: F(sx, tb), b: F(sx, t), label: feetInches(t - tb) })

  // Nearest neighbor each way along the curb, among objects on this sidewalk and planters on this line.
  const spans: [number, number][] = []
  for (const o of site.objects) {
    const ty = site.objectTypes[o.type]
    if (!ty || Math.hypot(o.x - (F(s0, tm)[0] + F(s1, tm)[0]) / 2, o.y - (F(s0, tm)[1] + F(s1, tm)[1]) / 2) > LOOK + p.n * MODULE) continue
    const fc = boxCorners(o.x, o.y, o.rot, ty.l, ty.w).map((q) => toFrame(L, q))
    const ts = fc.map((q) => q[1])
    if (Math.max(...ts) < 0 || Math.min(...ts) > t) continue // in the roadway, or past the building line
    const ss = fc.map((q) => q[0])
    spans.push([Math.min(...ss), Math.max(...ss)])
  }
  for (const q of others) if (q.line === p.line && q.id !== p.id) spans.push([L.s0 + q.k * SUB, L.s0 + q.k * SUB + q.n * MODULE])
  let right = Infinity
  let left = -Infinity
  for (const [a, b] of spans) {
    if (a >= s1 && a < right) right = a
    if (b <= s0 && b > left) left = b
  }
  if (right - s1 <= LOOK) out.push({ key: 'right', a: F(s1, tm), b: F(right, tm), label: feetInches(right - s1) })
  if (s0 - left <= LOOK) out.push({ key: 'left', a: F(left, tm), b: F(s0, tm), label: feetInches(s0 - left) })
  return out
}
