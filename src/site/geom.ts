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

export const onSidewalk = (p: XY) => site.sidewalks.some((s) => inPoly(p, s))

/** Sidewalk width at p: the width of the nearest centerline point. */
export function widthAt(p: XY) {
  let best = Infinity
  let w = 0
  for (const [x, y, ww] of site.widths) {
    const d = (x - p[0]) ** 2 + (y - p[1]) ** 2
    if (d < best) {
      best = d
      w = ww
    }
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
