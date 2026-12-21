// The buildable zone: where the DOT siting rules leave room for a planter, along each curb line.
// It is worked out on a 6 in. raster in the line's frame (s along the curb, t from it). What is
// shown is every 6 in. cell that some 3 ft cell fitting the zone covers (12-21: a field of dots
// with one outline per strip, no squaring into rectangles). Planters snap to that 6 in. grid. Each sidewalk has two
// strips (DOT p.13): along the curb, with the clear path on the building side, and along the
// building, with the clear path on the curb side. A planter in one strip pushes the other strip
// back so the clear path stays open between them.
// Rules from the DOT Permanent Planter Guidelines (2019), as summarized in the vault's Planter
// Constraints note (§2–§5), and the 12-19 decisions in the research notes.
import type { Mark, Planter, Side } from '../state/useDesignStore'
import { boxCorners, fromFrame, isCorner, MODULE, SETBACK, toFrame, walkRows } from './geom'
import { curbLines, type Line } from './lines'
import { busStops, grates, site } from './site'
import type { XY } from './types'

export const SUB = 0.5 // ft, grid step (12-21: 6 in., so the 18 in. setback is exact)
const DEPTH = 40 // ft from the curb the zone is checked to (the building strip needs the whole sidewalk)
const R = DEPTH / SUB // rows per column
export const ROW0 = Math.ceil(SETBACK / SUB) // first row past the 18 in. setback
export const CELL = MODULE / SUB // grid steps per 3 ft cell
export const MAX_CELLS = 5 // 15 ft: DOT's max for one unitary piece, and the only planter-level hard limit

const GAP = 3 // ft between pieces of a group (§5, Fig. 6)
const GROUP = 30 // ft, max length of a group, gaps included
const APART = 15 // ft between groups. Pieces closer than this join a group [interpretation, 12-19].
// 12-21 [assumption]: a facade "runs along the curb" if it's within 30° of it, tested 1 ft each way.
const FACE_PROBE = 1 // ft
const FACE_SLOPE = Math.tan(Math.PI / 6)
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

const GRATE = 3 // ft from a sidewalk grate (p.14); subway emergency exits get the same [assumption: a sidewalk hatch, like a cellar door]
const BUS_STOP = 15 // ft from a bus stop, along its entire length (p.14): the curb zone, from the block's start to its last sign (Adam, 12-21)

/** Clearance from what the user marks (p.13–14): a building's main entrance, a cellar door. */
export const MARK_CLEAR: Record<Mark['kind'], number> = { door: 5, cellar: 3 }

export const SIDES: Side[] = ['curb', 'bldg']
type Both = Record<Side, Uint8Array>
const both = (f: (s: Side) => Uint8Array): Both => ({ curb: f('curb'), bldg: f('bldg') })

/** Where a 3 ft cell starts: column k, row r (grid steps). */
export interface Anchor {
  side: Side
  k: number
  r: number
}

export interface LineZone {
  line: Line
  n: number // columns
  free: Both // n * R each, index k * R + r: the raw zone of each strip
  clear: Float32Array // n: the clear path each column needs, ft (0 where there is no zone)
  start: Both // n * R each: a 3 ft cell can start here (its CELL x CELL steps are all free)
  ok: Both // n * R each: covered by some such cell; this is what is drawn
}

/** Distance between rectangles [a0, a1] x [b0, b1] and [c0, c1] x [d0, d1]. */
const rectDist = (a0: number, a1: number, b0: number, b1: number, c0: number, c1: number, d0: number, d1: number) =>
  Math.hypot(Math.max(0, c0 - a1, a0 - c1), Math.max(0, d0 - b1, b0 - d1))

// ---------------------------------------------------------------- the parts that don't change

const statics = new Map<string, { n: number; free: Both; clear: Float32Array }>()

/** Clear cells of the given strips that are within `need` ft of the rectangle [sa, sb] x [ta, tb] (line frame). */
function clearAround(L: Line, n: number, arrs: Uint8Array[], sa: number, sb: number, ta: number, tb: number, need: number) {
  if (tb < -need || ta > DEPTH + need || sb < L.s0 - need || sa > L.s1 + need) return
  const k0 = Math.max(0, Math.floor((sa - need - L.s0) / SUB))
  const k1 = Math.min(n - 1, Math.ceil((sb + need - L.s0) / SUB))
  for (let k = k0; k <= k1; k++) {
    const x = L.s0 + k * SUB
    for (let r = ROW0; r < R; r++)
      if (rectDist(x, x + SUB, r * SUB, (r + 1) * SUB, sa, sb, ta, tb) < need - 1e-6) for (const f of arrs) f[k * R + r] = 0
  }
}

/** Sidewalk width, clear path, setback, corners and street objects: fixed for a site. */
function staticZone(L: Line) {
  const hit = statics.get(L.id)
  if (hit) return hit
  const n = Math.max(0, Math.floor((L.s1 - L.s0) / SUB))
  const free = both(() => new Uint8Array(n * R))
  const clear = new Float32Array(n)
  const corner = new Uint8Array(n)
  // Walk from the curb to the building line, row by row. The walk steps over short holes
  // (tree pits, grates), but no planter cell goes in one.
  const walks = Array.from({ length: n }, (_, k) => walkRows((t) => fromFrame(L, L.s0 + (k + 0.5) * SUB, t), SUB, DEPTH))
  const probe = FACE_PROBE / SUB
  // The walk ends at a facade running along the curb: on at least one side, the building line
  // FACE_PROBE ft away is within FACE_SLOPE of it. A recess is a step (one side still matches);
  // a facade at an angle, a chamfer or the cross street's buildings seen across a skewed
  // corner match on neither side.
  const facing = (k: number) =>
    [k - probe, k + probe].some((j) => j >= 0 && j < n && Math.abs(walks[j].depth - walks[k].depth) <= FACE_SLOPE * FACE_PROBE)
  // Corner quadrant: past the sidewalk there is no lot, only the cross street's sidewalk.
  const base = walks.map(({ depth: W }, k) => W > SETBACK && (W >= DEPTH || isCorner(L, L.s0 + (k + 0.5) * SUB, W, W)))
  // 12-21: or the lot it ends at doesn't front this curb (a skewed corner), in a run that reaches
  // the line's end or such a corner. Mid-block, an angled facade is just a facade.
  const quad = base.slice()
  const grow = (k: number, run: boolean) => {
    if (quad[k]) return true
    if (walks[k].depth <= SETBACK) return run // no sidewalk here (the curb's end): pass through
    if (run && !facing(k)) return (quad[k] = true)
    return false
  }
  for (let k = 0, run = true; k < n; k++) run = grow(k, run)
  for (let k = n - 1, run = true; k >= 0; k--) run = grow(k, run)
  for (let k = 0; k < n; k++) {
    const { rows, depth: W } = walks[k]
    if (W <= SETBACK) continue
    if (quad[k]) {
      corner[k] = 1
      continue
    }
    const C = Math.max(8, W / 2) // clear path: 8 ft or half the width, whichever is greater (§2)
    clear[k] = C
    for (let r = ROW0; r < rows.length; r++) {
      if (!rows[r]) continue
      const t0 = r * SUB
      const t1 = t0 + SUB
      if (t1 <= W - C + 1e-6) free.curb[k * R + r] = 1 // along the curb: C ft left before the building line
      if (t0 >= C - 1e-6 && t1 <= W + 1e-6) free.bldg[k * R + r] = 1 // along the building: C ft off the curb
    }
  }

  const pad = CROSSWALK / SUB
  for (let k = 0; k < n; k++)
    if (corner[k]) for (const f of SIDES) free[f].fill(0, Math.max(0, k - pad) * R, Math.min(n, k + pad + 1) * R)

  for (const o of site.objects) {
    const need = CLEARANCE[o.type]
    const ty = site.objectTypes[o.type]
    if (need === undefined || !ty) continue
    const fc = boxCorners(o.x, o.y, o.rot, ty.l, ty.w).map((p) => toFrame(L, p))
    const ss = fc.map((p) => p[0])
    const ts = fc.map((p) => p[1])
    clearAround(L, n, [free.curb, free.bldg], Math.min(...ss), Math.max(...ss), Math.min(...ts), Math.max(...ts), need)
  }
  // Subway grates and emergency exits (planimetric 2022): their extent in this line's frame.
  for (const ring of [...grates.grates, ...grates.exits]) {
    const fr = ring.map((p) => toFrame(L, p))
    const ss = fr.map((p) => p[0])
    const ts = fr.map((p) => p[1])
    clearAround(L, n, [free.curb, free.bldg], Math.min(...ss), Math.max(...ss), Math.min(...ts), Math.max(...ts), GRATE)
  }

  // Bus stops on this curb (reading: the curb zone, so 15 ft from it in every direction).
  for (const [sa, sb] of busOn(L)) clearAround(L, n, [free.curb, free.bldg], sa, sb, -1, 0, BUS_STOP)

  const out = { n, free, clear }
  statics.set(L.id, out)
  return out
}

let busSpans: Map<string, [number, number][]> | null = null

/**
 * The stretches of line L that bus stops cover, [s0, s1]. A stop can run along several curb
 * lines (a block face is sometimes split), so it is sampled every 2 ft and each sample goes to
 * the nearest curb line it lies just off.
 */
export function busOn(L: Line): [number, number][] {
  if (!busSpans) {
    const spans = new Map<string, [number, number][]>()
    const all = curbLines()
    for (const { zone: [x0, y0, x1, y1] } of busStops) {
      const len = Math.hypot(x1 - x0, y1 - y0) || 1
      const per = new Map<string, [number, number]>()
      for (let d = 0; d <= len; d += 2) {
        const p: XY = [x0 + ((x1 - x0) * d) / len, y0 + ((y1 - y0) * d) / len]
        let best: { id: string; s: number; t: number } | null = null
        for (const M of all) {
          const [s, t] = toFrame(M, p)
          if (s < M.s0 || s > M.s1 || t > 3 || t < -12) continue // the points sit about 2 ft out from the curb
          if (!best || Math.abs(t) < Math.abs(best.t)) best = { id: M.id, s, t }
        }
        if (!best) continue
        const r = per.get(best.id)
        per.set(best.id, r ? [Math.min(r[0], best.s), Math.max(r[1], best.s)] : [best.s, best.s])
      }
      for (const [id, r] of per) spans.set(id, [...(spans.get(id) ?? []), r])
    }
    busSpans = spans
  }
  return busSpans.get(L.id) ?? []
}

// ---------------------------------------------------------------- planters and grouping

export type Rect = [number, number, number, number] // k0, k1, r0, r1 in grid steps

/** The planter's cells, as grid-step rectangles (an L leaves out its notch). */
export function cellRects(p: Planter): Rect[] {
  const out: Rect[] = []
  for (let i = 0; i < p.n; i++)
    for (let j = 0; j < p.m; j++)
      if (!p.missing?.includes(`${i},${j}`)) out.push([p.k + i * CELL, p.k + (i + 1) * CELL, p.r + j * CELL, p.r + (j + 1) * CELL])
  return out
}

// A bench: a metal seat 18 in. deep off the planter wall, bolted through the wall from outside into a
// plate on the inside (Adam, 12-21). Its footprint counts as planter.
export const BENCH_D = 1.5 // ft
const BD = BENCH_D / SUB

/** Footprint of the bench on face `face` of cell (i, j) (i along, j across, in the planter's order). */
export function benchRect(p: Planter, i: number, j: number, face: string): Rect {
  const k0 = p.k + i * CELL
  const r0 = p.r + j * CELL
  if (face === '-x') return [k0 - BD, k0, r0, r0 + CELL]
  if (face === '+x') return [k0 + CELL, k0 + CELL + BD, r0, r0 + CELL]
  if (face === '-y') return [k0, k0 + CELL, r0 - BD, r0]
  return [k0, k0 + CELL, r0 + CELL, r0 + CELL + BD]
}

/** The planter's benches (keys "i,j,face"), as grid-step rectangles. */
export const benchRects = (p: Planter): Rect[] =>
  (p.benches ?? []).map((b) => {
    const [i, j, face] = b.split(',')
    return benchRect(p, +i, +j, face)
  })

/** Everything a planter takes up: its cells and its benches, which count as planter (Adam, 12-21). */
export const footprint = (p: Planter): Rect[] => [...cellRects(p), ...benchRects(p)]

/** A planter's extent along its line, benches included, in grid steps from the line's start. */
export function spanOf(p: Planter): [number, number] {
  const f = footprint(p)
  return [Math.min(...f.map((q) => q[0])), Math.max(...f.map((q) => q[1]))]
}

/** True if the rectangles overlap (more than touching). */
export const overlaps = (a: Rect, b: Rect) => a[0] < b[1] && b[0] < a[1] && a[2] < b[3] && b[2] < a[3]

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

/** Where a 3 ft cell can start (all CELL x CELL steps free), and the cells such cells cover. */
function okOf(free: Uint8Array, n: number) {
  const W = R + 1
  const sum = (P: Int32Array, k0: number, r0: number, k1: number, r1: number) => P[k1 * W + r1] - P[k0 * W + r1] - P[k1 * W + r0] + P[k0 * W + r0]
  const P = new Int32Array((n + 1) * W)
  for (let k = 0; k < n; k++)
    for (let r = 0; r < R; r++) P[(k + 1) * W + r + 1] = free[k * R + r] + P[k * W + r + 1] + P[(k + 1) * W + r] - P[k * W + r]
  const start = new Uint8Array(n * R)
  const Q = new Int32Array((n + 1) * W)
  for (let k = 0; k < n; k++)
    for (let r = 0; r < R; r++) {
      const s = k + CELL <= n && r + CELL <= R && sum(P, k, r, k + CELL, r + CELL) === CELL * CELL ? 1 : 0
      start[k * R + r] = s
      Q[(k + 1) * W + r + 1] = s + Q[k * W + r + 1] + Q[(k + 1) * W + r] - Q[k * W + r]
    }
  const ok = new Uint8Array(n * R)
  for (let k = 0; k < n; k++)
    for (let r = 0; r < R; r++) if (free[k * R + r] && sum(Q, Math.max(0, k - CELL + 1), Math.max(0, r - CELL + 1), k + 1, r + 1) > 0) ok[k * R + r] = 1
  return { start, ok }
}

function finish(line: Line, n: number, free: Both, clear: Float32Array): LineZone {
  const c = okOf(free.curb, n)
  const b = okOf(free.bldg, n)
  return { line, n, free, clear, start: { curb: c.start, bldg: b.start }, ok: { curb: c.ok, bldg: b.ok } }
}

/** The zone on one line, given the planters and marks already there. */
export function lineZone(L: Line, planters: Planter[], marks: Mark[] = []): LineZone {
  const st = staticZone(L)
  const n = st.n
  const free = both((f) => st.free[f].slice())
  const all = [free.curb, free.bldg]

  // Doors and cellar doors the user marked: hard limits on both strips.
  for (const mk of marks) if (mk.line === L.id) clearAround(L, n, all, mk.s0, mk.s1, mk.t0, mk.t1, MARK_CLEAR[mk.kind])

  const mine = planters.filter((p) => p.line === L.id)
  for (const p of mine)
    for (const [a, b, ta, tb] of footprint(p)) {
      // GAP ft around each cell and bench of a planter (pieces of a group sit 3 ft apart; touching pieces make one piece).
      const k0 = Math.max(0, Math.floor(a - GAP / SUB))
      const k1 = Math.min(n - 1, Math.ceil(b + GAP / SUB))
      for (let k = k0; k <= k1; k++)
        for (let r = ROW0; r < R; r++)
          if (rectDist(k, k + 1, r, r + 1, a, b, ta, tb) * SUB < GAP - 1e-6) for (const f of all) f[k * R + r] = 0
      // The clear path between this planter and the other strip, over the planter's length. DOT
      // also wants it for 15 ft either side (p.13); that is not checked (general warnings).
      const other = free[p.side === 'curb' ? 'bldg' : 'curb']
      for (let k = Math.max(0, a); k < Math.min(n, b); k++) {
        const C = st.clear[k]
        for (let r = ROW0; r < R; r++) {
          const near = p.side === 'curb' ? r * SUB < tb * SUB + C - 1e-6 : (r + 1) * SUB > ta * SUB - C + 1e-6
          if (near) other[k * R + r] = 0
        }
      }
    }

  // Nothing that would make a group longer than GROUP. Groups are counted per strip [assumption, 12-21].
  for (const side of SIDES) {
    const groups = groupsOf(mine.filter((p) => p.side === side).map(spanOf))
    if (groups.length) for (let k = 0; k < n; k++) if (joinedLength(groups, k, k + 1) > GROUP + 1e-6) free[side].fill(0, k * R, (k + 1) * R)
  }
  return finish(L, n, free, st.clear)
}

const zoneCache = new WeakMap<Planter[], { lines: Line[]; marks: Mark[]; zones: Map<string, LineZone> }>()
const lineCache = new Map<string, { key: string; zone: LineZone }>() // last zone per line, by what is on it

/** The zone on one line, reused while the planters and marks on that line are unchanged. */
function lineZoneCached(L: Line, planters: Planter[], marks: Mark[]) {
  const mine = planters.filter((p) => p.line === L.id)
  const mk = marks.filter((m) => m.line === L.id)
  const key = JSON.stringify([mine.map(({ side, k, n, r, m, missing, benches }) => [side, k, n, r, m, missing ?? [], benches ?? []]), mk.map(({ kind, s0, s1, t0, t1 }) => [kind, s0, s1, t0, t1])])
  const hit = lineCache.get(L.id)
  if (hit && hit.key === key) return hit.zone
  const zone = lineZone(L, mine, mk)
  lineCache.set(L.id, { key, zone })
  return zone
}

/** Zones for the given lines, memoized on the planter and mark lists. */
export function zonesFor(lines: Line[], planters: Planter[], marks: Mark[] = []) {
  const hit = zoneCache.get(planters)
  if (hit && hit.lines === lines && hit.marks === marks) return hit.zones
  const zones = new Map(lines.map((l) => [l.id, lineZoneCached(l, planters, marks)]))
  zoneCache.set(planters, { lines, marks, zones })
  return zones
}

// ---------------------------------------------------------------- drawing

/** True if n cells along from column k, m rows across from row r, are all free on that side. */
function fits(z: LineZone, side: Side, k: number, n: number, r: number, m: number) {
  if (k < 0 || k + n * CELL > z.n || r < 0 || r + m * CELL > R) return false
  const ok = z.free[side]
  for (let c = k; c < k + n * CELL; c++) for (let q = r; q < r + m * CELL; q++) if (!ok[c * R + q]) return false
  return true
}

/** True if the grid-step rectangle is all free on that side. */
export function fitsRect(z: LineZone, side: Side, [k0, k1, r0, r1]: Rect) {
  if (k0 < 0 || k1 > z.n || r0 < 0 || r1 > R) return false
  const ok = z.free[side]
  for (let c = k0; c < k1; c++) for (let q = r0; q < r1; q++) if (!ok[c * R + q]) return false
  return true
}

/** True if planter p's cells and benches all fit with its corner at column k, row r. */
const fitsCells = (z: LineZone, side: Side, p: Planter, k: number, r: number) => footprint({ ...p, k, r }).every((q) => fitsRect(z, side, q))

/** The groups of planters on one strip of a line. */
export const groupsOn = (others: Planter[], line: string, side: Side) => groupsOf(others.filter((q) => q.line === line && q.side === side).map(spanOf))

/** True if a piece spanning [a, b] (grid steps) is at most MAX_CELLS cells long and keeps its group within GROUP ft. */
export const spanOk = (groups: [number, number][], [a, b]: [number, number]) =>
  b - a <= MAX_CELLS * CELL && (!groups.length || joinedLength(groups, a, b) <= GROUP + 1e-6)

const groupOk = (groups: [number, number][], k: number, n: number) => !groups.length || joinedLength(groups, k, k + n * CELL) <= GROUP + 1e-6

/** The 3 ft cell under site point p: one that fits, covers p, and is nearest to centered on it. */
export function cellAt(zones: Map<string, LineZone>, p: XY): { line: string; cell: Anchor } | null {
  for (const z of zones.values()) {
    const [s, t] = toFrame(z.line, p)
    const x = (s - z.line.s0) / SUB
    const y = t / SUB
    const k = Math.floor(x)
    const r = Math.floor(y)
    if (k < 0 || k >= z.n || r < 0 || r >= R) continue
    for (const side of SIDES) {
      if (!z.ok[side][k * R + r]) continue
      const k0 = Math.round(x - CELL / 2)
      const r0 = Math.round(y - CELL / 2)
      let best: Anchor | null = null
      let bd = Infinity
      for (let ka = k - CELL + 1; ka <= k; ka++)
        for (let ra = r - CELL + 1; ra <= r; ra++) {
          if (ka < 0 || ra < 0 || !z.start[side][ka * R + ra]) continue
          const d = Math.hypot(ka - k0, ra - r0)
          if (d < bd) [bd, best] = [d, { side, k: ka, r: ra }]
        }
      if (best) return { line: z.line.id, cell: best }
    }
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
  const side = a.side
  const groups = groupsOf(others.filter((q) => q.line === L.id && q.side === side).map(spanOf))
  const it = Math.max(-MAX_CELLS + 1, Math.min(MAX_CELLS - 1, Math.floor(((s - L.s0) / SUB - a.k) / CELL)))
  let lo = 0
  let hi = 0
  const step = Math.sign(it)
  for (let i = step; step && i !== it + step; i += step) {
    const nlo = Math.min(lo, i)
    const nhi = Math.max(hi, i)
    const k = a.k + nlo * CELL
    if (!fits(z, side, k, nhi - nlo + 1, a.r, 1) || !groupOk(groups, k, nhi - nlo + 1)) break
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
    if (!fits(z, side, k, n, a.r + nj0 * CELL, nj1 - nj0 + 1)) break
    j0 = nj0
    j1 = nj1
  }
  return { id: 'draft', line: L.id, side, k, n, r: a.r + j0 * CELL, m: j1 - j0 + 1 }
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
    const tries: [number, number][] = []
    for (let dk = -CELL; dk <= CELL; dk++) for (let dr = -CELL; dr <= CELL; dr++) tries.push([dk, dr])
    tries.sort((a, b) => Math.hypot(...a) - Math.hypot(...b))
    for (const [dk, dr] of tries) {
      const k = k0 + dk
      const r = r0 + dr
      for (const side of p.side === 'bldg' ? (['bldg', 'curb'] as Side[]) : SIDES) {
        const groups = groupsOn(others, z.line.id, side)
        const q = { ...p, line: z.line.id, side, k, r }
        if (fitsCells(z, side, p, k, r) && spanOk(groups, spanOf(q))) return q
      }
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
  const free = both((f) => after.free[f].slice())
  if (k1 > k0) for (const f of SIDES) free[f].set(before.free[f].subarray(k0 * R, k1 * R), k0 * R)
  return finish(after.line, after.n, free, after.clear)
}

// ---------------------------------------------------------------- drawing the zone

type Seg = [number, number, number, number] // s0, t0, s1, t1

/** One outline per strip: the edges between drawn cells and the rest, in the line's frame. */
export function outlineOf(z: LineZone): Seg[] {
  const L = z.line
  const n = z.n
  const out: Seg[] = []
  for (const side of SIDES) {
    const ok = z.ok[side]
    const at = (k: number, r: number) => k >= 0 && k < n && r >= 0 && r < R && ok[k * R + r] === 1
    for (let r = 0; r <= R; r++) {
      let run = -1
      for (let k = 0; k <= n; k++) {
        const e = k < n && at(k, r - 1) !== at(k, r)
        if (e && run < 0) run = k
        if (!e && run >= 0) {
          out.push([L.s0 + run * SUB, r * SUB, L.s0 + k * SUB, r * SUB])
          run = -1
        }
      }
    }
    for (let k = 0; k <= n; k++) {
      let run = -1
      for (let r = 0; r <= R; r++) {
        const e = r < R && at(k - 1, r) !== at(k, r)
        if (e && run < 0) run = r
        if (!e && run >= 0) {
          out.push([L.s0 + k * SUB, run * SUB, L.s0 + k * SUB, r * SUB])
          run = -1
        }
      }
    }
  }
  return out
}

const DOT = 1 // ft between the grid's dots (12-21); planters snap at SUB
/** Dots every DOT ft on one lattice per line (so the field is continuous), inside the drawn cells. */
export function dotsOf(z: LineZone): XY[] {
  const L = z.line
  const out: XY[] = []
  const st = Math.round(DOT / SUB)
  for (const side of SIDES) {
    const ok = z.ok[side]
    const at = (k: number, r: number) => k >= 0 && k < z.n && r >= 0 && r < R && ok[k * R + r] === 1
    for (let k = st; k < z.n; k += st)
      for (let r = st; r < R; r += st) if (at(k - 1, r - 1) && at(k, r - 1) && at(k - 1, r) && at(k, r)) out.push([L.s0 + k * SUB, r * SUB])
  }
  return out
}

/** A planter of n cells, one row, placed where it fits nearest site point p (the starting planter). */
export function plantNear(zones: Map<string, LineZone>, p: XY, n: number, facing?: XY): Planter | null {
  let best: { d: number; q: Planter } | null = null
  for (const z of zones.values()) {
    // 12-21: only the curbs on the property's own side of its street (their sidewalk faces back
    // toward the property), so the planter moves along the block, not around the corner.
    if (facing && z.line.v[0] * facing[0] + z.line.v[1] * facing[1] > -0.94) continue
    // Not alongside a bus stop either (Adam, 12-21): past its stretch of the block and its 15 ft.
    const bus = facing ? busOn(z.line) : []
    const byBus = (k: number) => {
      const a = z.line.s0 + k * SUB
      const b = a + n * MODULE
      return bus.some(([sa, sb]) => a < sb + BUS_STOP && b > sa - BUS_STOP)
    }
    const [s, t] = toFrame(z.line, p)
    // Either strip, whichever fits nearest (12-21: a bus stop or grates can close the curb strip
    // in front of the property). Along the curb it hugs the curb; along the building, the building.
    for (const side of SIDES)
      for (let k = 0; k + n * CELL <= z.n; k++)
        for (let i = 0; i < R; i++) {
          const r = side === 'curb' ? ROW0 + i : R - CELL - i
          if (r < ROW0 || r > R - CELL || byBus(k) || !fits(z, side, k, n, r, 1)) continue
          const d = Math.hypot(z.line.s0 + (k + (n * CELL) / 2) * SUB - s, (r + CELL / 2) * SUB - t)
          if (!best || d < best.d) best = { d, q: { id: 'P1', line: z.line.id, side, k, n, r, m: 1 } }
          break
        }
  }
  return best?.q ?? null
}
