// Where cars can park (12-19; one rectangle per stretch since 12-21). The parking lane of each curb line, except
// where the curb is kept clear at one typical moment (weekday 1 PM, data/processing/06_parking_signs.py):
// sign zones, bus stops (the same curb zones the planter rule uses, 12-21), hydrants, bike corrals
// and corners. Approximate on purpose: it's
// context for the planters, not a parking map.
import { toFrame } from './geom'
import type { Line } from './lines'
import { signs, site } from './site'
import { busOn } from './zone'
import type { XY } from './types'

export const CAR = { l: 15 } // ft: shorter stretches are left out [assumption: one car]
export const LANE = 8 // ft, parking lane width [assumption]
const CLUSTER = 120 // ft: signs of one kind closer than this mark one zone [assumption]
const PAD = 5 // ft past the first and last sign of a zone
const LONE = 30 // ft each way from a lone no-parking sign [assumption: arrows aren't used]
const HYDRANT = 15 // ft each way: NYC no-parking distance from a hydrant
const SHELTER = 25 // ft each way past a bus shelter's ends [assumption]
const CORNER = 15 // ft back from each end of a curb line [assumption: the crosswalk starts about there]

/** A stretch of curb where cars can park, s from a to b along line L. */
export interface ParkingSpan {
  L: Line
  a: number
  b: number
}

/** The line nearest p with p's t (ft from the curb, negative in the roadway) in [tMin, tMax], and p's s on it. */
function nearestLine(lines: Line[], p: XY, tMin: number, tMax: number) {
  let best: { L: Line; s: number; d: number } | null = null
  for (const L of lines) {
    const [s, t] = toFrame(L, p)
    if (t < tMin || t > tMax || s < L.s0 - 5 || s > L.s1 + 5) continue
    if (!best || Math.abs(t) < best.d) best = { L, s, d: Math.abs(t) }
  }
  return best
}

export function parkingSpans(lines: Line[]): ParkingSpan[] {
  const blocked = new Map<string, [number, number][]>(lines.map((L) => [L.id, [[L.s0, L.s0 + CORNER], [L.s1 - CORNER, L.s1]]]))
  const add = (L: Line, a: number, b: number) => blocked.get(L.id)!.push([a, b])

  // Sign zones: signs of a kind along a line, clustered.
  const bySide = new Map<string, { L: Line; ss: number[] }>()
  for (const [x, y, kind] of signs.signs) {
    if (kind === 'bus') continue // bus stops come from their curb zones, below
    const hit = nearestLine(lines, [x, y], -35, 2)
    if (!hit) continue
    const k = `${hit.L.id}|${kind}`
    const g = bySide.get(k) ?? { L: hit.L, ss: [] }
    g.ss.push(hit.s)
    bySide.set(k, g)
  }
  for (const [k, { L, ss }] of bySide) {
    ss.sort((a, b) => a - b)
    let start = 0
    for (let i = 1; i <= ss.length; i++) {
      if (i < ss.length && ss[i] - ss[i - 1] < CLUSTER) continue
      if (i - start === 1) add(L, ss[start] - LONE, ss[start] + LONE)
      else add(L, ss[start] - PAD, ss[i - 1] + PAD)
      start = i
    }
  }

  // Bus stops: from the block's start to the last sign (data/processing/09_bus_stops.py).
  for (const L of lines) for (const [a, b] of busOn(L)) add(L, a, b)

  // Street objects that keep the lane clear.
  for (const o of site.objects) {
    const t = site.objectTypes[o.type]
    if (o.type === 'hydrant') {
      const hit = nearestLine(lines, [o.x, o.y], 0, 20)
      if (hit) add(hit.L, hit.s - HYDRANT, hit.s + HYDRANT)
    } else if (o.type === 'bus_shelter') {
      const hit = nearestLine(lines, [o.x, o.y], 0, 20)
      if (hit) add(hit.L, hit.s - t.l / 2 - SHELTER, hit.s + t.l / 2 + SHELTER)
    } else if (o.type === 'bike_corral') {
      const hit = nearestLine(lines, [o.x, o.y], -15, 2)
      if (hit) add(hit.L, hit.s - t.l / 2 - 1, hit.s + t.l / 2 + 1)
    }
  }

  // What's left, in spans long enough for a car.
  const out: ParkingSpan[] = []
  for (const L of lines) {
    const bs = blocked.get(L.id)!.sort((a, b) => a[0] - b[0])
    let cur = L.s0
    for (const [a, b] of bs) {
      if (a - cur >= CAR.l) out.push({ L, a: cur, b: Math.min(a, L.s1) })
      cur = Math.max(cur, b)
    }
    if (L.s1 - cur >= CAR.l) out.push({ L, a: cur, b: L.s1 })
  }
  return out
}
