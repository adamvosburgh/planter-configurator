// The buildable zone: where the DOT siting rules leave room for a planter, along each curb line.
// It is worked out on a 1 ft raster in the line's frame (s along the curb, t from it), then
// squared off into rectangles with whole-foot corners (12-21). Planters snap to that 1 ft grid.
// Rules from the DOT Permanent Planter Guidelines (2019), as summarized in the vault's Planter
// Constraints note (§2–§5), and the 12-19 decisions in the research notes.
import type { Planter } from '../state/useDesignStore'
import { boxCorners, fromFrame, isCorner, MODULE, onSidewalk, SETBACK, toFrame, widthAt } from './geom'
import type { Line } from './lines'
import { site } from './site'
import type { XY } from './types'

export const SUB = 1 // ft, grid step (12-21: whole feet; was 6 in.)
const DEPTH = 20 // ft from the curb the zone is checked to
const R = DEPTH / SUB // rows per column
export const ROW0 = Math.ceil(SETBACK / SUB) // first row past the 18 in. setback, rounded up to 2 ft
export const CELL = MODULE / SUB // grid steps per 3 ft cell
export const MAX_CELLS = 5 // 15 ft: DOT's max for one unitary piece, and the only planter-level hard limit

const NARROW = 12.5 // ft, no planters on narrower sidewalks (§2)
const GAP = 3 // ft between pieces of a group (§5, Fig. 6)
const GROUP = 30 // ft, max length of a group, gaps included
const APART = 15 // ft between groups. Pieces closer than this join a group [interpretation, 12-19].
const CROSSWALK = 10 // ft back from the corner quadrant [assumption: a crosswalk's outer edge ≈ the building line extended]

// Min distance from a planter, ft (§4). Bike corrals sit in the parking lane and subway
// entrances inside buildings are left to the general list.
export const CLEARANCE: Record<string, number> = {
  hydrant: 10,
  bus_shelter: 15, // DOT: the bus stop's entire length; only the shelter is mapped
  subway_stair: 15, // open side; 5 ft at the closed end and sides. Orientation not in the data.
  bike_rack: 8,
  bike_wave: 8,
  bench: 5,
  leaning_bar: 5,
  linknyc: 5,
  meter: 4,
  tree_pit: 3, // edge of tree pit; a living tree also needs 5 ft from the trunk (a planter warning)
}

/** A rectangle of the zone, in grid steps: columns k0..k1 (s), rows r0..r1 (t), ends exclusive. */
export interface Box {
  k0: number
  k1: number
  r0: number
  r1: number
}

/** Where a 3 ft cell starts: column k, row r (grid steps). */
export interface Anchor {
  k: number
  r: number
}

export interface LineZone {
  line: Line
  n: number // columns
  free: Uint8Array // n * R, index k * R + r: the raw zone
  boxes: Box[]
  ok: Uint8Array // n * R: inside a box
}

/** Distance between rectangles [a0, a1] x [b0, b1] and [c0, c1] x [d0, d1]. */
const rectDist = (a0: number, a1: number, b0: number, b1: number, c0: number, c1: number, d0: number, d1: number) =>
  Math.hypot(Math.max(0, c0 - a1, a0 - c1), Math.max(0, d0 - b1, b0 - d1))

// ---------------------------------------------------------------- the parts that don't change

const statics = new Map<string, { n: number; free: Uint8Array }>()

/** Sidewalk width, clear path, setback, corners and street objects: fixed for a site. */
function staticZone(L: Line) {
  const hit = statics.get(L.id)
  if (hit) return hit
  const n = Math.max(0, Math.floor((L.s1 - L.s0) / SUB))
  const free = new Uint8Array(n * R)
  const corner = new Uint8Array(n)
  for (let k = 0; k < n; k++) {
    const s = L.s0 + (k + 0.5) * SUB
    // Walk in from the setback to where the sidewalk ends (the building line).
    let q = ROW0
    while (q < R && onSidewalk(fromFrame(L, s, (q + 0.5) * SUB))) q++
    if (q === ROW0) continue
    const W = widthAt(fromFrame(L, s, 3))
    // Corner quadrant: past the sidewalk there is no lot, only the cross street's sidewalk.
    if (isCorner(L, s, q * SUB, W)) {
      corner[k] = 1
      continue
    }
    if (W < NARROW) continue
    const tmax = Math.min(q * SUB, W - Math.max(8, W / 2)) // clear path: 8 ft or half the width (§2)
    for (let r = ROW0; (r + 1) * SUB <= tmax + 1e-6; r++) free[k * R + r] = 1
  }

  const pad = CROSSWALK / SUB
  for (let k = 0; k < n; k++) if (corner[k]) free.fill(0, Math.max(0, k - pad) * R, Math.min(n, k + pad + 1) * R)

  const block = (sa: number, sb: number, ta: number, tb: number, need: number) => {
    if (tb < -need || ta > DEPTH + need || sb < L.s0 - need || sa > L.s1 + need) return
    const k0 = Math.max(0, Math.floor((sa - need - L.s0) / SUB))
    const k1 = Math.min(n - 1, Math.ceil((sb + need - L.s0) / SUB))
    for (let k = k0; k <= k1; k++) {
      const x = L.s0 + k * SUB
      for (let r = ROW0; r < R; r++)
        if (free[k * R + r] && rectDist(x, x + SUB, r * SUB, (r + 1) * SUB, sa, sb, ta, tb) < need) free[k * R + r] = 0
    }
  }
  for (const o of site.objects) {
    const need = CLEARANCE[o.type]
    const ty = site.objectTypes[o.type]
    if (need === undefined || !ty) continue
    const fc = boxCorners(o.x, o.y, o.rot, ty.l, ty.w).map((p) => toFrame(L, p))
    const ss = fc.map((p) => p[0])
    const ts = fc.map((p) => p[1])
    block(Math.min(...ss), Math.max(...ss), Math.min(...ts), Math.max(...ts), need)
  }
  const out = { n, free }
  statics.set(L.id, out)
  return out
}

// ---------------------------------------------------------------- planters and grouping

/** A planter's extent along its line, in grid steps from the line's start. */
export const spanOf = (p: Planter): [number, number] => [p.k, p.k + p.n * CELL]

/** Pieces closer than APART, merged into groups (sorted). */
function groupsOf(spans: [number, number][]) {
  const out: [number, number][] = []
  for (const [a, b] of [...spans].sort((x, y) => x[0] - y[0])) {
    const g = out[out.length - 1]
    if (g && (a - g[1]) * SUB < APART) g[1] = Math.max(g[1], b)
    else out.push([a, b])
  }
  return out
}

/** Length (ft) of the group that a piece from column a to b would join (itself, if none). */
function joinedLength(groups: [number, number][], a: number, b: number) {
  let lo = a
  let hi = b
  for (const [ga, gb] of groups)
    if (Math.max(0, ga - b, a - gb) * SUB < APART) {
      lo = Math.min(lo, ga)
      hi = Math.max(hi, gb)
    }
  return (hi - lo) * SUB
}

/**
 * Square the raw zone off into rectangles. Each column keeps its longest run of free rows;
 * neighboring columns with the same run make one box. Runs shorter than a cell are trimmed at
 * the ends of a stretch and, in the middle, cut to what they share with a neighbor.
 */
function boxesOf(free: Uint8Array, n: number): Box[] {
  const col: [number, number][] = []
  for (let k = 0; k < n; k++) {
    let best: [number, number] = [0, 0]
    for (let r = 0; r < R; ) {
      if (!free[k * R + r]) {
        r++
        continue
      }
      let e = r
      while (e < R && free[k * R + e]) e++
      if (e - r > best[1] - best[0]) best = [r, e]
      r = e
    }
    col.push(best[1] - best[0] >= CELL ? best : [0, 0])
  }
  const out: Box[] = []
  for (let k = 0; k < n; ) {
    if (col[k][1] === 0) {
      k++
      continue
    }
    // One stretch: columns whose runs overlap by at least a cell.
    let e = k + 1
    while (e < n && col[e][1] > 0 && Math.min(col[e][1], col[e - 1][1]) - Math.max(col[e][0], col[e - 1][0]) >= CELL) e++
    const runs: Box[] = []
    for (let c = k; c < e; c++) {
      const g = runs[runs.length - 1]
      if (g && g.r0 === col[c][0] && g.r1 === col[c][1]) g.k1 = c + 1
      else runs.push({ k0: c, k1: c + 1, r0: col[c][0], r1: col[c][1] })
    }
    for (;;) {
      const i = runs.reduce((m, b, j) => (b.k1 - b.k0 < CELL && (m < 0 || b.k1 - b.k0 < runs[m].k1 - runs[m].k0) ? j : m), -1)
      if (i < 0) break
      const b = runs[i]
      const opts = [runs[i - 1], runs[i + 1]]
        .filter(Boolean)
        .map((nb) => ({ nb, r0: Math.max(nb.r0, b.r0), r1: Math.min(nb.r1, b.r1) }))
        .filter((o) => o.r1 - o.r0 >= CELL)
        .sort((x, y) => y.r1 - y.r0 - (x.r1 - x.r0))
      runs.splice(i, 1)
      if (!opts.length || i === 0 || i === runs.length) continue // at an end, or nothing shared: trim
      const { nb, r0, r1 } = opts[0]
      nb.k0 = Math.min(nb.k0, b.k0)
      nb.k1 = Math.max(nb.k1, b.k1)
      nb.r0 = r0
      nb.r1 = r1
    }
    // Neighbors that came out the same make one box.
    for (const b of runs) {
      const g = out[out.length - 1]
      if (g && g.k1 === b.k0 && g.r0 === b.r0 && g.r1 === b.r1) g.k1 = b.k1
      else if (b.k1 - b.k0 >= CELL) out.push({ ...b })
    }
    k = e
  }
  return out
}

function finish(line: Line, n: number, free: Uint8Array): LineZone {
  const boxes = boxesOf(free, n)
  const ok = new Uint8Array(n * R)
  for (const b of boxes) for (let k = b.k0; k < b.k1; k++) ok.fill(1, k * R + b.r0, k * R + b.r1)
  return { line, n, free, boxes, ok }
}

/** The zone on one line, given the planters already there. */
export function lineZone(L: Line, planters: Planter[]): LineZone {
  const st = staticZone(L)
  const n = st.n
  const free = st.free.slice()
  const mine = planters.filter((p) => p.line === L.id)

  // GAP ft around each planter (pieces of a group sit 3 ft apart; touching pieces make one piece).
  for (const p of mine) {
    const [a, b] = spanOf(p)
    const ta = p.r
    const tb = p.r + p.m * CELL
    const k0 = Math.max(0, Math.floor(a - GAP / SUB))
    const k1 = Math.min(n - 1, Math.ceil(b + GAP / SUB))
    for (let k = k0; k <= k1; k++)
      for (let r = ROW0; r < R; r++)
        if (free[k * R + r] && rectDist(k, k + 1, r, r + 1, a, b, ta, tb) * SUB < GAP - 1e-6) free[k * R + r] = 0
  }

  // Nothing that would make a group longer than GROUP.
  const groups = groupsOf(mine.map(spanOf))
  if (groups.length) for (let k = 0; k < n; k++) if (joinedLength(groups, k, k + 1) > GROUP + 1e-6) free.fill(0, k * R, (k + 1) * R)
  return finish(L, n, free)
}

const zoneCache = new WeakMap<Planter[], { lines: Line[]; zones: Map<string, LineZone> }>()

/** Zones for the given lines, memoized on the planter list. */
export function zonesFor(lines: Line[], planters: Planter[]) {
  const hit = zoneCache.get(planters)
  if (hit && hit.lines === lines) return hit.zones
  const zones = new Map(lines.map((l) => [l.id, lineZone(l, planters)]))
  zoneCache.set(planters, { lines, zones })
  return zones
}

// ---------------------------------------------------------------- drawing

/** True if n cells along from column k, m rows across from row r, all lie in the zone's boxes. */
function fits(z: LineZone, k: number, n: number, r: number, m: number) {
  if (k < 0 || k + n * CELL > z.n || r < 0 || r + m * CELL > R) return false
  for (let c = k; c < k + n * CELL; c++) for (let q = r; q < r + m * CELL; q++) if (!z.ok[c * R + q]) return false
  return true
}

const groupOk = (groups: [number, number][], k: number, n: number) => !groups.length || joinedLength(groups, k, k + n * CELL) <= GROUP + 1e-6

/** The 3 ft cell nearest site point p, snapped to the grid and kept inside the box under p. */
export function cellAt(zones: Map<string, LineZone>, p: XY): { line: string; cell: Anchor } | null {
  for (const z of zones.values()) {
    const [s, t] = toFrame(z.line, p)
    const x = (s - z.line.s0) / SUB
    const y = t / SUB
    const b = z.boxes.find((b) => x >= b.k0 && x <= b.k1 && y >= b.r0 && y <= b.r1)
    if (!b) continue
    const k = Math.max(b.k0, Math.min(b.k1 - CELL, Math.round(x - CELL / 2)))
    const r = Math.max(b.r0, Math.min(b.r1 - CELL, Math.round(y - CELL / 2)))
    return { line: z.line.id, cell: { k, r } }
  }
  return null
}

/**
 * The draft planter for a drag from cell a toward site point p. It grows a cell at a time
 * along the curb, up to MAX_CELLS, and stops at the first cell that leaves the zone or would
 * make its group too long. Then it grows across, over rows that fit its whole length.
 */
export function growDraft(z: LineZone, others: Planter[], a: Anchor, p: XY): Planter {
  const L = z.line
  const [s, t] = toFrame(L, p)
  const groups = groupsOf(others.filter((q) => q.line === L.id).map(spanOf))
  const it = Math.max(-MAX_CELLS + 1, Math.min(MAX_CELLS - 1, Math.floor(((s - L.s0) / SUB - a.k) / CELL)))
  let lo = 0
  let hi = 0
  const step = Math.sign(it)
  for (let i = step; step && i !== it + step; i += step) {
    const nlo = Math.min(lo, i)
    const nhi = Math.max(hi, i)
    const k = a.k + nlo * CELL
    if (!fits(z, k, nhi - nlo + 1, a.r, 1) || !groupOk(groups, k, nhi - nlo + 1)) break
    lo = nlo
    hi = nhi
  }
  const k = a.k + lo * CELL
  const n = hi - lo + 1
  const jt = Math.floor((t / SUB - a.r) / CELL)
  let j0 = 0
  let j1 = 0
  const sj = Math.sign(jt)
  for (let j = sj; sj && j !== jt + sj; j += sj) {
    const nj0 = Math.min(j0, j)
    const nj1 = Math.max(j1, j)
    if (!fits(z, k, n, a.r + nj0 * CELL, nj1 - nj0 + 1)) break
    j0 = nj0
    j1 = nj1
  }
  return { id: 'draft', line: L.id, k, n, r: a.r + j0 * CELL, m: j1 - j0 + 1 }
}

/** Columns a drag from a could still grow over: they keep the zone from before the drag. */
export const reachOf = (a: Anchor): [number, number] => [a.k - (MAX_CELLS - 1) * CELL, a.k + MAX_CELLS * CELL]

/**
 * Where planter p lands if its cell (gi, gj) (counted from its corner) is dragged to site point
 * `target`: on the grid, keeping its size. If it doesn't fit there, the nearest fit within a
 * cell's reach is used. Null if none.
 */
export function placeAt(zones: Map<string, LineZone>, others: Planter[], p: Planter, gi: number, gj: number, target: XY): Planter | null {
  for (const z of zones.values()) {
    const [s, t] = toFrame(z.line, target)
    const x = (s - z.line.s0) / SUB
    const y = t / SUB
    if (x < 0 || x > z.n || y < 0 || y > DEPTH / SUB) continue
    const k0 = Math.round(x - CELL / 2) - gi * CELL
    const r0 = Math.round(y - CELL / 2) - gj * CELL
    const groups = groupsOf(others.filter((q) => q.line === z.line.id).map(spanOf))
    const tries: [number, number][] = []
    for (let dk = -CELL; dk <= CELL; dk++) for (let dr = -CELL; dr <= CELL; dr++) tries.push([dk, dr])
    tries.sort((a, b) => Math.hypot(...a) - Math.hypot(...b))
    for (const [dk, dr] of tries) {
      const k = k0 + dk
      const r = r0 + dr
      if (fits(z, k, p.n, r, p.m) && groupOk(groups, k, p.n)) return { ...p, line: z.line.id, k, r }
    }
  }
  return null
}

/**
 * What to show on the drafted line mid-drag: the zone with the draft counted as placed, except
 * over the columns the drag can still reach, which keep the zone from before the drag.
 */
export function dragView(before: LineZone, after: LineZone, reach: [number, number]): LineZone {
  const k0 = Math.max(0, reach[0])
  const k1 = Math.min(after.n, reach[1])
  const free = after.free.slice()
  if (k1 > k0) free.set(before.free.subarray(k0 * R, k1 * R), k0 * R)
  return finish(after.line, after.n, free)
}

// ---------------------------------------------------------------- drawing the zone

type Seg = [number, number, number, number] // s0, t0, s1, t1

/** The boxes' outlines, as segments in the line's frame. */
export function outlineOf(z: LineZone): Seg[] {
  const L = z.line
  const out: Seg[] = []
  for (const b of z.boxes) {
    const s0 = L.s0 + b.k0 * SUB
    const s1 = L.s0 + b.k1 * SUB
    const t0 = b.r0 * SUB
    const t1 = b.r1 * SUB
    out.push([s0, t0, s1, t0], [s1, t0, s1, t1], [s1, t1, s0, t1], [s0, t1, s0, t0])
  }
  return out
}

/** Grid points inside the boxes (s, t in the line's frame). */
export function dotsOf(z: LineZone): XY[] {
  const L = z.line
  const out: XY[] = []
  for (const b of z.boxes)
    for (let k = b.k0 + 1; k < b.k1; k++) for (let r = b.r0 + 1; r < b.r1; r++) out.push([L.s0 + k * SUB, r * SUB])
  return out
}

/** A planter of n cells, one row, placed where it fits nearest site point p (the starting planter). */
export function plantNear(zones: Map<string, LineZone>, p: XY, n: number): Planter | null {
  let best: { d: number; q: Planter } | null = null
  for (const z of zones.values()) {
    const [s, t] = toFrame(z.line, p)
    for (const b of z.boxes)
      for (let k = b.k0; k + n * CELL <= b.k1; k++) {
        if (!fits(z, k, n, b.r0, 1)) continue
        const d = Math.hypot(z.line.s0 + (k + (n * CELL) / 2) * SUB - s, b.r0 * SUB - t)
        if (!best || d < best.d) best = { d, q: { id: 'P1', line: z.line.id, k, n, r: b.r0, m: 1 } }
      }
  }
  return best?.q ?? null
}
