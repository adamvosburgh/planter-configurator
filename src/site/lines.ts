// Curb lines: the straight runs of each curb polyline, one per block face (or part of one where
// the curb bends). Each has its own grid frame: s along the curb, t from the curb into the sidewalk.
import { inCorridor, type Focus } from './focus'
import { fromFrame, onSidewalk, type Frame } from './geom'
import { site } from './site'
import type { XY } from './types'

export interface Line extends Frame {
  id: string
  s0: number // s at the run's start
  s1: number // s at its end
}

const TOL = 0.75 // ft: a run stays one line while every curb vertex is this close to its chord [assumption]
const MIN_RUN = 10 // ft: shorter runs are corner returns, where planters aren't allowed anyway

/** True if every vertex between a and b is within TOL of the chord a-b. */
function straight(pl: XY[], a: number, b: number) {
  const [ax, ay] = pl[a]
  const [bx, by] = pl[b]
  const len = Math.hypot(bx - ax, by - ay) || 1
  for (let i = a + 1; i < b; i++) if (Math.abs((bx - ax) * (pl[i][1] - ay) - (by - ay) * (pl[i][0] - ax)) / len > TOL) return false
  return true
}

function makeLine(id: string, a: XY, b: XY): Line | null {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1])
  if (len < MIN_RUN) return null
  const u: XY = [(b[0] - a[0]) / len, (b[1] - a[1]) / len]
  const mid: XY = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  // v points into the sidewalk; curbs with no sidewalk on either side (medians, islands) are skipped.
  for (const v of [[-u[1], u[0]], [u[1], -u[0]]] as XY[]) {
    if (!onSidewalk([mid[0] + v[0] * 3, mid[1] + v[1] * 3])) continue
    const c = a[0] * v[0] + a[1] * v[1]
    const s0 = a[0] * u[0] + a[1] * u[1]
    return { id, u, v, c, s0, s1: s0 + len }
  }
  return null
}

let cache: Line[] | null = null
let byId: Map<string, Line> | null = null

export function curbLines(): Line[] {
  if (cache) return cache
  const out: Line[] = []
  site.curbs.forEach((pl, ci) => {
    let a = 0
    for (let b = 1; b < pl.length; b++) {
      if (b + 1 < pl.length && straight(pl, a, b + 1)) continue
      const l = makeLine(`${ci}.${a}`, pl[a], pl[b])
      if (l) out.push(l)
      a = b
    }
  })
  cache = out
  byId = new Map(out.map((l) => [l.id, l]))
  return out
}

export function lineById(id: string): Line {
  if (!byId) curbLines()
  return byId!.get(id)!
}

/** Lines with any part inside the focus corridor. */
export function corridorLines(f: Focus): Line[] {
  return curbLines().filter((l) => {
    for (let s = l.s0; s <= l.s1; s += 10) if (inCorridor(f, fromFrame(l, s, 0))) return true
    return inCorridor(f, fromFrame(l, l.s1, 0))
  })
}
