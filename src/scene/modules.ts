// Option C parts (data/production/models/optionC.glb, from data/processing/05_export_modules.py)
// and which part goes in each cell: pick() and place() from data/temp/lap_optionC.py, plus the
// InsideCorner post at an L, S or T's inside corners (inside_corners() there, 12-21).
import { useEffect, useState } from 'react'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import url from '../../data/production/models/optionC.glb?url'

export const PART_LIFT = 5.5 / 12 // ft: the parts' feet reach 5.5 in. below their origin

export interface PartGeo {
  mesh: THREE.BufferGeometry
  edges: THREE.BufferGeometry
}
export type Parts = Record<string, PartGeo>

let parts: Parts | null = null
let loading: Promise<Parts> | null = null

function load() {
  loading ??= new GLTFLoader().loadAsync(url).then((g) => {
    const out: Parts = {}
    g.scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return
      const mesh = o.geometry as THREE.BufferGeometry
      mesh.computeVertexNormals()
      out[o.name] = { mesh, edges: new THREE.EdgesGeometry(mesh, 35) }
    })
    parts = out
    return out
  })
  return loading
}

/** The part geometries, once loaded (null until then). */
export function useParts() {
  const [p, setP] = useState(parts)
  useEffect(() => {
    if (!p) load().then(setP)
  }, [p])
  return p
}

// Each part's footprint in its block (inches: x0, x1, y0, y1) and the sides that are walls.
const PARTS: Record<string, [[number, number, number, number], string[]]> = {
  Corner: [[-36, 0, -36, 0], ['-x', '-y']],
  StraightEdge: [[-18, 18, -36, 0], ['-y']],
  Edge: [[-36, 0, -18, 18], ['-x']],
  Cap: [[-36, 0, -18, 18], ['-x', '-y', '+y']],
  Straight: [[-18, 18, -18, 18], ['-y', '+y']],
  Base: [[-18, 18, -18, 18], []],
}
const NORMAL: Record<string, [number, number]> = { '-x': [-1, 0], '+x': [1, 0], '-y': [0, -1], '+y': [0, 1] }
const ORDER = ['Corner', 'Edge', 'Cap', 'Straight', 'Base', 'StraightEdge']

function rotSide(side: string, k: number) {
  let n = NORMAL[side]
  for (let i = 0; i < k; i++) n = [-n[1], n[0]]
  return Object.keys(NORMAL).find((s) => NORMAL[s][0] === n[0] && NORMAL[s][1] === n[1])!
}

/** The part and quarter-turns for a cell with these walls; null for a lone cell (no such part). */
export function pick(walls: string[]): [string, number] | null {
  const want = [...walls].sort().join()
  for (const name of ORDER)
    for (let k = 0; k < 4; k++)
      if (
        PARTS[name][1]
          .map((s) => rotSide(s, k))
          .sort()
          .join() === want
      )
        return [name, k]
  return null
}

/**
 * Where part `name`, turned k quarter-turns, sits in cell (i, j) of a planter's local grid: a
 * rotation about the vertical and an offset in feet, in three.js local axes (x along, -z across).
 */
export function place(name: string, k: number, i: number, j: number) {
  const [x0, x1, y0, y1] = PARTS[name][0]
  const a = (k * Math.PI) / 2
  const rot = ([x, y]: [number, number]) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)]
  const p = rot([x0, y0])
  const q = rot([x1, y1])
  const dx = (36 * i - Math.min(p[0], q[0])) / 12
  const dy = (36 * j - Math.min(p[1], q[1])) / 12
  return { rotY: a, x: dx, z: -dy }
}

type Has = (i: number, j: number) => boolean

/** Walls of cell (i, j): every side without a neighboring cell. */
export function wallsAt(has: Has, i: number, j: number) {
  const w: string[] = []
  if (!has(i - 1, j)) w.push('-x')
  if (!has(i + 1, j)) w.push('+x')
  if (!has(i, j - 1)) w.push('-y')
  if (!has(i, j + 1)) w.push('+y')
  return w
}

/**
 * InsideCorner posts: at each grid point where exactly 3 of the 4 cells around are filled. The
 * post's block has its empty cell at +x, +y; `rotY` turns that to the planter's empty cell.
 * Position in feet, three.js local axes like place().
 */
export function insideCorners(has: Has, n: number, m: number) {
  const turns: Record<string, number> = { '1,1': 0, '-1,1': 1, '-1,-1': 2, '1,-1': 3 }
  const out: { x: number; z: number; rotY: number }[] = []
  for (let a = 1; a < n; a++)
    for (let b = 1; b < m; b++) {
      const empty = (
        [
          [a - 1, b - 1, -1, -1],
          [a, b - 1, 1, -1],
          [a - 1, b, -1, 1],
          [a, b, 1, 1],
        ] as const
      ).filter(([i, j]) => !has(i, j))
      if (empty.length === 1) out.push({ x: (36 * a) / 12, z: (-36 * b) / 12, rotY: (turns[`${empty[0][2]},${empty[0][3]}`] * Math.PI) / 2 })
    }
  return out
}
