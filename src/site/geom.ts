import type { Poly, Ring, XY } from './types'
import { site } from './site'

export const MODULE = 3 // ft, Option C cell
export const SETBACK = 1.5 // ft, DOT minimum from the face of curb; the grid starts here

const dot = (a: XY, b: XY) => a[0] * b[0] + a[1] * b[1]

function inRing(p: XY, r: Ring) {
  let inside = false
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i]
    const [xj, yj] = r[j]
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

export function inPoly(p: XY, poly: Poly) {
  return inRing(p, poly[0]) && !poly.slice(1).some((h) => inRing(p, h))
}

type Box = [number, number, number, number]
const boxOf = (poly: Poly): Box => {
  const xs = poly[0].map((q) => q[0])
  const ys = poly[0].map((q) => q[1])
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}
const inBox = (p: XY, b: Box) => p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3]

let walkBoxes: Box[] | null = null
export function onSidewalk(p: XY) {
  walkBoxes ??= site.sidewalks.map(boxOf)
  return site.sidewalks.some((s, i) => inBox(p, walkBoxes![i]) && inPoly(p, s))
}

let lotBoxes: Box[][] | null = null
let infillBoxes: Box[] | null = null
export const GAP_OK = 3 // ft: a walk across the sidewalk steps over holes this short (tree pits, grates)

/**
 * A walk across the sidewalk from at(0), in rows `step` ft deep, sampled at each row's middle:
 * which rows are sidewalk (or the sliver between sidewalk and lot), and the depth to the last one
 * before a gap longer than GAP_OK. Walking from the curb, depth is the sidewalk width (12-21:
 * measured per 6 in. along the curb, replacing the nearest centerline sample).
 */
export function walkRows(at: (t: number) => XY, step: number, max: number) {
  const rows: boolean[] = []
  let last = 0
  for (let i = 0; i * step < max; i++) {
    const p = at((i + 0.5) * step)
    const w = onSidewalk(p) || inInfill(p)
    rows.push(w)
    if (w) last = i + 1
    else if ((i + 1 - last) * step > GAP_OK) break
  }
  return { rows, depth: last * step }
}

/** Sidewalk width at s along curb line f: curb face to building line. */
export const sidewalkDepth = (f: Frame, s: number) => walkRows((t) => fromFrame(f, s, t), 0.5, 40).depth

/** In the sliver between a lot and the sidewalk (drawn as sidewalk). */
export function inInfill(p: XY) {
  infillBoxes ??= (site.infill ?? []).map(boxOf)
  return (site.infill ?? []).some((poly, i) => inBox(p, infillBoxes![i]) && inPoly(p, poly))
}

/** Inside any tax lot, or the sliver between a lot and the sidewalk. */
export function inLot(p: XY) {
  lotBoxes ??= site.lotShapes.map((l) => l.polys.map(boxOf))
  infillBoxes ??= (site.infill ?? []).map(boxOf)
  return (
    site.lotShapes.some((l, i) => l.polys.some((poly, j) => inBox(p, lotBoxes![i][j]) && inPoly(p, poly))) ||
    (site.infill ?? []).some((poly, i) => inBox(p, infillBoxes![i]) && inPoly(p, poly))
  )
}

/**
 * Corner quadrant, for a point s along curb line f whose sidewalk is d ft deep and W ft wide:
 * past the sidewalk there is no lot, only the cross street's sidewalk.
 */
export const isCorner = (f: Frame, s: number, d: number, W: number) =>
  ![d + 1, d + 3, d + 6, W + 3].some((t) => inLot(fromFrame(f, s, t)))

// Centerline width points binned on a BIN ft grid, so the nearest one is found quickly.
const BIN = 20
let bins: Map<number, number[]> | null = null
const binKey = (i: number, j: number) => (i + 1000) * 2000 + (j + 1000)

function buildBins() {
  const m = new Map<number, number[]>()
  site.widths.forEach(([x, y], n) => {
    const k = binKey(Math.floor(x / BIN), Math.floor(y / BIN))
    const b = m.get(k)
    if (b) b.push(n)
    else m.set(k, [n])
  })
  return m
}

/** Sidewalk width at p: the width of the nearest centerline point. */
export function widthAt(p: XY) {
  bins ??= buildBins()
  const bi = Math.floor(p[0] / BIN)
  const bj = Math.floor(p[1] / BIN)
  let best = Infinity
  let w = 0
  const look = (i: number, j: number) => {
    for (const n of bins!.get(binKey(i, j)) ?? []) {
      const [x, y, ww] = site.widths[n]
      const d = (x - p[0]) ** 2 + (y - p[1]) ** 2
      if (d < best) {
        best = d
        w = ww
      }
    }
  }
  // Search rings of bins outward; once the best point is within the searched square, it is the nearest.
  for (let r = 0; r <= 8; r++) {
    for (let i = bi - r; i <= bi + r; i++)
      for (let j = bj - r; j <= bj + r; j++) if (Math.max(Math.abs(i - bi), Math.abs(j - bj)) === r) look(i, j)
    if (best <= (r * BIN) ** 2) return w
  }
  return w
}

function segDist(p: XY, a: XY, b: XY) {
  const ab: XY = [b[0] - a[0], b[1] - a[1]]
  const t = Math.max(0, Math.min(1, dot([p[0] - a[0], p[1] - a[1]], ab) / (dot(ab, ab) || 1)))
  return Math.hypot(a[0] + t * ab[0] - p[0], a[1] + t * ab[1] - p[1])
}

/** Distance between two convex polygons (0 if they overlap). */
export function polyDist(a: XY[], b: XY[]) {
  if (a.some((p) => inRing(p, b)) || b.some((p) => inRing(p, a))) return 0
  let d = Infinity
  for (const [P, Q] of [
    [a, b],
    [b, a],
  ])
    for (const p of P) for (let i = 0; i < Q.length; i++) d = Math.min(d, segDist(p, Q[i], Q[(i + 1) % Q.length]))
  return d
}

export function distToPolys(p: XY, polys: Poly[]) {
  let d = Infinity
  for (const poly of polys) {
    if (inPoly(p, poly)) return 0
    for (const r of poly) for (let i = 0; i < r.length - 1; i++) d = Math.min(d, segDist(p, r[i], r[i + 1]))
  }
  return d
}

/**
 * Grid frame of the nearest curb. u runs along the curb, v points from the curb into the
 * sidewalk. A point's grid coordinates are s = p·u (along) and t = p·v − c (distance from the
 * curb line). Cells are MODULE wide in s from 0, and in t from SETBACK.
 */
export interface Frame {
  u: XY
  v: XY
  c: number
}

export function curbFrame(p: XY): Frame {
  let best = Infinity
  let a: XY = [0, 0]
  let b: XY = [1, 0]
  for (const line of site.curbs)
    for (let i = 0; i < line.length - 1; i++) {
      const d = segDist(p, line[i], line[i + 1])
      if (d < best) {
        best = d
        a = line[i]
        b = line[i + 1]
      }
    }
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
  let u: XY = [(b[0] - a[0]) / len, (b[1] - a[1]) / len]
  if (u[0] < 0 || (u[0] === 0 && u[1] < 0)) u = [-u[0], -u[1]] // same grid either way along a curb
  let v: XY = [-u[1], u[0]]
  if (dot([p[0] - a[0], p[1] - a[1]], v) < 0) v = [-v[0], -v[1]]
  return { u, v, c: dot(a, v) }
}

export const toFrame = (f: Frame, p: XY): XY => [dot(p, f.u), dot(p, f.v) - f.c]
export const fromFrame = (f: Frame, s: number, t: number): XY => [
  s * f.u[0] + (t + f.c) * f.v[0],
  s * f.u[1] + (t + f.c) * f.v[1],
]

/** Footprint corners of a box centered at (x, y), l along `rot`, w across it. */
export function boxCorners(x: number, y: number, rot: number, l: number, w: number): XY[] {
  const c = Math.cos(rot)
  const s = Math.sin(rot)
  return [
    [-l / 2, -w / 2],
    [l / 2, -w / 2],
    [l / 2, w / 2],
    [-l / 2, w / 2],
  ].map(([a, b]) => [x + a * c - b * s, y + a * s + b * c])
}
