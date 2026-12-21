// Growing a planter onto the cells beside it (12-21, Adam: "+" next to a selected planter), and
// where a bench module can go. Both are checked like everything else in the zone: the zone is
// worked out without the planter itself (as a move does), so its own 3 ft clearance doesn't
// block it, while the clear path, setback, object clearances and other planters still do.
import { cellList, fromCells, type Planter } from '../state/useDesignStore'
import { MODULE, toFrame } from './geom'
import { lineById } from './lines'
import type { XY } from './types'
import { benchRect, benchRects, CELL, fitsRect, footprint, groupsOn, overlaps, spanOf, spanOk, SUB, type LineZone, type Rect } from './zone'

const cellRect = (p: Planter, i: number, j: number): Rect => [p.k + i * CELL, p.k + (i + 1) * CELL, p.r + j * CELL, p.r + (j + 1) * CELL]

/** The planter's grid cell (i along, j across, in its order) under site point q; may be outside it. */
export function cellUnder(p: Planter, q: XY): [number, number] {
  const L = lineById(p.line)
  const [s, t] = toFrame(L, q)
  return [Math.floor((s - L.s0 - p.k * SUB) / MODULE), Math.floor((t - p.r * SUB) / MODULE)]
}

/**
 * The planter with these cells added, if that is allowed: every new cell in the zone (z is the
 * zone without p), the whole piece at most 15 ft long with its benches and its group within
 * 30 ft, and no two cells meeting only at a corner. Null if not.
 */
function withCells(z: LineZone, others: Planter[], p: Planter, add: [number, number][]): Planter | null {
  const have = new Set(cellList(p).map(([a, b]) => `${a},${b}`))
  const fresh = add.filter(([a, b]) => !have.has(`${a},${b}`))
  if (!fresh.every(([a, b]) => fitsRect(z, p.side, cellRect(p, a, b)))) return null
  // not over one of its own benches: growing would silently drop it (remove the bench first)
  const benches = benchRects(p)
  if (fresh.some(([a, b]) => benches.some((r) => overlaps(r, cellRect(p, a, b))))) return null
  const q = fromCells(p, [...cellList(p), ...fresh])
  if (!q || !spanOk(groupsOn(others, p.line, p.side), spanOf(q))) return null
  return q
}

/** Cells beside planter p (touching it along a side) that it could grow onto. */
export function growCells(z: LineZone, others: Planter[], p: Planter): [number, number][] {
  const have = new Set(cellList(p).map(([a, b]) => `${a},${b}`))
  const out = new Map<string, [number, number]>()
  for (const [a, b] of cellList(p))
    for (const [da, db] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const c: [number, number] = [a + da, b + db]
      const key = `${c[0]},${c[1]}`
      if (have.has(key) || out.has(key)) continue
      if (withCells(z, others, p, [c])) out.set(key, c)
    }
  return [...out.values()]
}

/**
 * The planter grown by a drag from cell `a` (one of growCells) toward cell `to`: a block of
 * cells, first along, then across, each step kept only if the planter is still allowed (as
 * drawing a new planter grows).
 */
export function growTo(z: LineZone, others: Planter[], p: Planter, a: [number, number], to: [number, number]): Planter {
  const block = (i0: number, i1: number, j0: number, j1: number) => {
    const out: [number, number][] = []
    for (let i = Math.min(i0, i1); i <= Math.max(i0, i1); i++) for (let j = Math.min(j0, j1); j <= Math.max(j0, j1); j++) out.push([i, j])
    return out
  }
  let best = withCells(z, others, p, [a]) ?? p
  let i1 = a[0]
  const si = Math.sign(to[0] - a[0])
  for (let i = a[0] + si; si && i !== to[0] + si; i += si) {
    const q = withCells(z, others, p, block(a[0], i, a[1], a[1]))
    if (!q) break
    ;[best, i1] = [q, i]
  }
  const sj = Math.sign(to[1] - a[1])
  for (let j = a[1] + sj; sj && j !== to[1] + sj; j += sj) {
    const q = withCells(z, others, p, block(a[0], i1, a[1], j))
    if (!q) break
    best = q
  }
  return best
}

/**
 * True if a bench can go on face `face` of cell (i, j): the face is an outside wall, the bench
 * fits the zone (z, without p) and doesn't run into another of its benches, and the planter stays
 * within 15 ft with its group within 30 ft. The bench counts as planter (Adam, 12-21).
 */
export function benchOk(z: LineZone, others: Planter[], p: Planter, i: number, j: number, face: string): boolean {
  const step: Record<string, [number, number]> = { '-x': [-1, 0], '+x': [1, 0], '-y': [0, -1], '+y': [0, 1] }
  const [da, db] = step[face]
  const have = new Set(cellList(p).map(([a, b]) => `${a},${b}`))
  if (!have.has(`${i},${j}`) || have.has(`${i + da},${j + db}`)) return false
  const r = benchRect(p, i, j, face)
  if (!fitsRect(z, p.side, r) || benchRects(p).some((b) => overlaps(b, r)) || footprint(p).some((c) => overlaps(c, r))) return false
  const q = { ...p, benches: [...(p.benches ?? []), `${i},${j},${face}`] }
  return spanOk(groupsOn(others, p.line, p.side), spanOf(q))
}
