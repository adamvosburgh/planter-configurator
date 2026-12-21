import { useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import type { ThreeEvent } from '@react-three/fiber'
import { fromFrame, MODULE, toFrame } from '../site/geom'
import { lineById } from '../site/lines'
import { site } from '../site/site'
import type { XY } from '../site/types'
import { BENCH_D, cellAt, growDraft, placeAt, reachOf, SUB, zonesFor, type Anchor, type LineZone } from '../site/zone'
import { benchOk, cellUnder, growCells, growTo } from '../site/grow'
import { hasCell, samePlanter, treeSpot, useDesignStore, type Planter } from '../state/useDesignStore'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { insideCorners, pick as pickPart, place, PART_LIFT, useParts, wallsAt } from './modules'
import { CURB } from './SiteLayers'
import { Tree } from './Tree'
import { treeOf } from '../site/tree'
import { useCorridorLines } from './corridor'

export const PLANTER_H = 3 // ft, DOT's preferred height; one Option C cell is 3 x 3 x 3 (plus 5.5 in. feet)

const GAP = 0.08 // ft, drawn gap between cells so the joints read (boxes stand in for a lone cell or until the parts load)
const box = new THREE.BoxGeometry(MODULE - GAP, PLANTER_H, MODULE - GAP)
const edges = new THREE.EdgesGeometry(box)
// Grays, so the light and shadow show the shape (12-21: the black selected planter read as a silhouette).
const M = {
  normal: new THREE.MeshLambertMaterial({ color: '#b9b9b4' }),
  selected: new THREE.MeshLambertMaterial({ color: '#8f8f8a' }),
  draft: new THREE.MeshLambertMaterial({ color: '#b9b9b4', transparent: true, opacity: 0.6 }),
  erase: new THREE.MeshLambertMaterial({ color: '#ffffff', transparent: true, opacity: 0.25 }),
  edge: new THREE.LineBasicMaterial({ color: '#1a1a1a' }),
  edgeOn: new THREE.LineBasicMaterial({ color: '#000000' }),
  soil: new THREE.MeshLambertMaterial({ color: '#7d7a72' }),
  // uplight, 12-21
  lamp: new THREE.MeshLambertMaterial({ color: '#3a3a3a' }),
  lens: new THREE.MeshBasicMaterial({ color: '#ffffff' }),
  beam: new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide }),
}

// The bench module (12-21, Adam): one sheet of steel that runs up the planter wall, bends outward
// and becomes the seat; bolted through the vertical part. Only the flat seat is perforated (about
// 25% open), and its front and sides are turned down into a lip so no cut edge is exposed. 3 ft
// long, one per cell face, 18 in. deep. Local axes: x along the wall, +z out from it, y up.
const IN = 1 / 12
const SEAT_H = 18 * IN // top of the seat [assumption: a typical seat height]
const BEND_R = 3 * IN // [assumption]
// The sheet starts where the planter wall is flat: the feet are 3.5 in. and the bottom round 6 in.,
// so the wall is flat from 9.5 in. up; the sheet starts at 10 in., leaving ~5 in. of plate for bolts.
const PLATE_FROM = 10 * IN
const LIP = 1 * IN // [assumption] lip turned down on the seat's front and sides
const BORDER = 1 * IN // [assumption] solid border round the holes
// 1 in. round holes, staggered (60 deg) on 1.9 in. centers: 0.907 (1 / 1.9)^2 = 25% open (Adam: ~25%)
const HOLE_R = 0.5 * IN
const PITCH = 1.9 * IN
const BENCH_L = MODULE - 0.1 // ft, 3 ft module less a joint

const OFF = 0.01 // ft off the wall face, so it doesn't flicker against it
const SEAT_Z = OFF + BEND_R // where the bend ends and the flat seat starts

/** The sheet's profile up the wall and round the bend (z out from the wall, y up). */
const PROFILE: [number, number][] = (() => {
  const pts: [number, number][] = [[OFF, PLATE_FROM]]
  for (let k = 0; k <= 10; k++) {
    const a = (k / 10) * (Math.PI / 2)
    pts.push([OFF + BEND_R - BEND_R * Math.cos(a), SEAT_H - BEND_R + BEND_R * Math.sin(a)])
  }
  return pts
})()

/** The hole centers on the seat, (x, z), staggered and centered inside the border. */
const HOLES: [number, number][] = (() => {
  const row = (PITCH * Math.sqrt(3)) / 2
  const x0 = -BENCH_L / 2 + BORDER + HOLE_R
  const x1 = BENCH_L / 2 - BORDER - HOLE_R
  const z0 = SEAT_Z + BORDER + HOLE_R
  const z1 = BENCH_D - BORDER - HOLE_R
  const rows = Math.floor((z1 - z0) / row) + 1
  const zs = z0 + (z1 - z0 - (rows - 1) * row) / 2
  const out: [number, number][] = []
  for (let r = 0; r < rows; r++) {
    const shift = r % 2 ? PITCH / 2 : 0
    const n = Math.floor((x1 - x0 - shift) / PITCH) + 1
    const xs = (x0 + x1 - (n - 1) * PITCH) / 2
    for (let c = 0; c < n; c++) out.push([xs + c * PITCH, zs + r * row])
  }
  return out
})()

const BENCH_GEO = (() => {
  const L = BENCH_L / 2
  const quad = (a: number[], b: number[], c: number[], d: number[]) => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...d], 3))
    return g
  }
  const parts: THREE.BufferGeometry[] = []
  // up the wall and round the bend
  for (let k = 1; k < PROFILE.length; k++) {
    const [za, ya] = PROFILE[k - 1]
    const [zb, yb] = PROFILE[k]
    parts.push(quad([-L, ya, za], [L, ya, za], [L, yb, zb], [-L, yb, zb]))
  }
  // the flat seat, with its holes
  const shape = new THREE.Shape()
  shape.moveTo(-L, SEAT_Z)
  shape.lineTo(L, SEAT_Z)
  shape.lineTo(L, BENCH_D)
  shape.lineTo(-L, BENCH_D)
  shape.closePath()
  for (const [x, z] of HOLES) {
    const h = new THREE.Path()
    h.absarc(x, z, HOLE_R, 0, 2 * Math.PI, true)
    shape.holes.push(h)
  }
  // shape (x, z) in its plane -> (x, SEAT_H, z)
  parts.push(new THREE.ShapeGeometry(shape, 8).rotateX(Math.PI / 2).translate(0, SEAT_H, 0).toNonIndexed())
  // the lip: front and both sides, turned down
  const yl = SEAT_H - LIP
  parts.push(quad([-L, SEAT_H, BENCH_D], [L, SEAT_H, BENCH_D], [L, yl, BENCH_D], [-L, yl, BENCH_D]))
  for (const x of [-L, L]) parts.push(quad([x, SEAT_H, SEAT_Z], [x, SEAT_H, BENCH_D], [x, yl, BENCH_D], [x, yl, SEAT_Z]))
  const g = mergeGeometries(parts.map((q) => (q.index ? q.toNonIndexed() : q)).map((q) => (q.deleteAttribute('uv'), q.deleteAttribute('normal'), q)))!
  g.computeVertexNormals()
  return g
})()

/** Outline: the sheet's profile and edges, the lip's bottom edge and corners (not the holes). */
const BENCH_EDGES = (() => {
  const L = BENCH_L / 2
  const yl = SEAT_H - LIP
  const pts: number[] = []
  for (const x of [-L, L]) {
    for (let k = 1; k < PROFILE.length; k++) pts.push(x, PROFILE[k - 1][1], PROFILE[k - 1][0], x, PROFILE[k][1], PROFILE[k][0])
    pts.push(x, SEAT_H, SEAT_Z, x, SEAT_H, BENCH_D) // seat side
    pts.push(x, yl, SEAT_Z, x, yl, BENCH_D) // lip bottom, side
    pts.push(x, SEAT_H, SEAT_Z, x, yl, SEAT_Z) // lip end at the bend
    pts.push(x, SEAT_H, BENCH_D, x, yl, BENCH_D) // corner
  }
  pts.push(-L, PLATE_FROM, OFF, L, PLATE_FROM, OFF) // bottom edge on the wall
  pts.push(-L, SEAT_H, BENCH_D, L, SEAT_H, BENCH_D) // front edge
  pts.push(-L, yl, BENCH_D, L, yl, BENCH_D) // lip bottom, front
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
})()

const sheet = (color: string, opacity = 1) =>
  new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide, transparent: opacity < 1, opacity, depthWrite: opacity === 1 })
const BM = {
  normal: sheet('#6f7276'),
  selected: sheet('#55585c'),
  draft: sheet('#6f7276', 0.6),
  add: sheet('#6f7276', 0.5),
  bad: sheet('#c0392b', 0.45),
  remove: sheet('#ffffff', 0.35),
}
const STEP: Record<string, [number, number]> = { '-x': [-1, 0], '+x': [1, 0], '-y': [0, -1], '+y': [0, 1] }

/** Where the bench on face `face` of cell (i, j) sits in the planter's frame: position and turn. */
function benchAt(i: number, j: number, face: string, n: number, flipped: boolean) {
  const [du, dv] = STEP[face]
  const u = (i + 0.5 + du / 2) * MODULE // along, in the planter's order
  const v = (j + 0.5 + dv / 2) * MODULE // across
  const vx = flipped ? -du : du
  const vz = -dv
  return { pos: [flipped ? n * MODULE - u : u, -PART_LIFT, -v] as [number, number, number], rotY: Math.atan2(vx, vz) }
}
const RIM = PLANTER_H - PART_LIFT // top of the walls, in the planter's frame
const SOIL_DOWN = 0.02 // ft: soil fills to the rim (no freeboard, 12-18); this only keeps it off the wall tops
const WALL = 2 / 12 // ft, the soil surface stops this far in from the outside

type State = 'normal' | 'selected' | 'draft'

/**
 * The planter's local frame: x along the curb, -z away from it (three.js), origin at the corner
 * on the curb side, feet resting on the sidewalk. x runs whichever way keeps the frame unmirrored.
 */
function frameOf(p: Planter) {
  const L = lineById(p.line)
  const s0 = L.s0 + p.k * SUB
  const ta = p.r * SUB
  const flipped = L.u[0] * L.v[1] - L.u[1] * L.v[0] < 0
  const x: XY = flipped ? [-L.u[0], -L.u[1]] : L.u
  const y = L.v
  const o = fromFrame(L, flipped ? s0 + p.n * MODULE : s0, ta)
  const m = new THREE.Matrix4().set(x[0], 0, -y[0], o[0], 0, 1, 0, CURB + PART_LIFT, -x[1], 0, y[1], -o[1], 0, 0, 0, 1)
  return { m, flipped }
}

function PlanterMesh({ p, state }: { p: Planter; state: State }) {
  const tool = useDesignStore((s) => s.tool)
  const select = useDesignStore((s) => s.select)
  const eraseCell = useDesignStore((s) => s.eraseCell)
  const setHoverMode = useDesignStore((s) => s.setHoverMode)
  const parts = useParts()
  const hoverBench = useDesignStore((s) => s.hoverBench)
  const lines = useCorridorLines()
  const [over, setOver] = useState<string | null>(null) // cell under the eraser, "i,j" in the planter's order
  const { m, flipped } = useMemo(() => frameOf(p), [p])
  const live = state !== 'draft'
  // Draw: the event passes on to the draw plane, which selects and moves (the no-op handlers are
  // what make r3f hit-test the planter at all: on press, and on hover for the move cursor).
  const pick = live && tool === 'draw' ? () => {} : undefined
  const erase = live && tool === 'erase'
  const benchTool = live && tool === 'bench'
  const rows = p.m
  const col = (li: number) => (flipped ? p.n - 1 - li : li) // frame column -> column in the planter's own order
  const has = (li: number, lj: number) => li >= 0 && li < p.n && hasCell(p, col(li), lj)
  const items = []
  for (let li = 0; li < p.n; li++)
    for (let lj = 0; lj < rows; lj++) {
      if (!has(li, lj)) continue
      const i = col(li)
      const key = `${i},${lj}`
      const part = pickPart(wallsAt(has, li, lj))
      const geo = parts && part ? parts[part[0]] : null
      const at = geo && part ? place(part[0], part[1], li, lj) : null
      const hot = erase && over === key
      items.push(
        <mesh
          key={`${li},${lj}`}
          geometry={geo ? geo.mesh : box}
          material={hot ? M.erase : M[state]}
          position={at ? [at.x, 0, at.z] : [MODULE * (li + 0.5), PLANTER_H / 2 - PART_LIFT, -MODULE * (lj + 0.5)]}
          rotation-y={at ? at.rotY : 0}
          userData={{ cell: key }}
          castShadow={state !== 'draft'}
          receiveShadow
          onPointerOver={erase ? (e) => (e.stopPropagation(), setOver(key), setHoverMode('erase')) : undefined}
          onPointerMove={benchTool ? (e) => (e.stopPropagation(), benchHover(e, i, lj)) : undefined}
          onPointerOut={erase ? () => (setOver((o) => (o === key ? null : o)), setHoverMode('pan')) : benchTool ? benchOut : undefined}
          onClick={erase ? (e) => (e.stopPropagation(), eraseCell(p.id, i, lj), setOver(null), setHoverMode('pan')) : benchTool ? benchClick : undefined}
        >
          <lineSegments geometry={geo ? geo.edges : edges} material={state === 'selected' && !hot ? M.edgeOn : M.edge} raycast={() => null} />
        </mesh>,
      )
    }
  // Inside corners of an L, S or T: the InsideCorner post (once the parts load).
  const post = parts?.InsideCorner
  if (post)
    for (const c of insideCorners(has, p.n, rows))
      items.push(
        <mesh key={`post:${c.x},${c.z}`} geometry={post.mesh} material={M[state]} position={[c.x, 0, c.z]} rotation-y={c.rotY} castShadow={state !== 'draft'} receiveShadow raycast={() => null}>
          <lineSegments geometry={post.edges} material={state === 'selected' ? M.edgeOn : M.edge} raycast={() => null} />
        </mesh>,
      )
  // Benches, and in the bench tool the one under the pointer (dark: click removes it; light: click adds it; red: it doesn't fit).
  const preview = benchTool && hoverBench?.id === p.id ? hoverBench : null
  const benchKeys = [...(p.benches ?? [])]
  if (preview && !benchKeys.includes(preview.key)) benchKeys.push(preview.key)
  for (const key of benchKeys) {
    const [bi, bj, face] = key.split(',')
    const at = benchAt(+bi, +bj, face, p.n, flipped)
    const isNew = !p.benches?.includes(key)
    const mat = isNew ? (preview!.ok ? BM.add : BM.bad) : preview?.key === key ? BM.remove : BM[state]
    items.push(
      <mesh
        key={`bench:${key}`}
        geometry={BENCH_GEO}
        material={mat}
        position={at.pos}
        rotation-y={at.rotY}
        castShadow={state !== 'draft' && !isNew}
        raycast={isNew ? () => null : undefined}
        onPointerMove={benchTool && !isNew ? (e) => (e.stopPropagation(), useDesignStore.getState().setHoverBench({ id: p.id, key, ok: true }), setHoverMode('bench')) : undefined}
        onPointerOut={benchTool && !isNew ? benchOut : undefined}
        onClick={benchTool && !isNew ? (e) => (e.stopPropagation(), useDesignStore.getState().toggleBench(p.id, key)) : undefined}
      >
        <lineSegments geometry={BENCH_EDGES} material={M.edge} raycast={() => null} />
      </mesh>,
    )
  }

  function benchHover(e: ThreeEvent<PointerEvent>, i: number, j: number) {
    const L = lineById(p.line)
    const [s, t] = toFrame(L, [e.point.x, -e.point.z])
    const du = s - L.s0 - p.k * SUB - i * MODULE
    const dv = t - p.r * SUB - j * MODULE
    const dist: Record<string, number> = { '-x': du, '+x': MODULE - du, '-y': dv, '+y': MODULE - dv }
    let face: string | null = null
    for (const f of Object.keys(STEP)) if (!hasCell(p, i + STEP[f][0], j + STEP[f][1]) && (face === null || dist[f] < dist[face])) face = f
    const st = useDesignStore.getState()
    if (!face) return (st.setHoverBench(null), setHoverMode('pan'))
    const key = `${i},${j},${face}`
    let ok = !!p.benches?.includes(key)
    if (!ok) {
      const others = st.planters.filter((q) => q.id !== p.id)
      const z = zonesFor(lines, others, st.marks).get(p.line)
      ok = !!z && benchOk(z, others, p, i, j, face)
    }
    st.setHoverBench({ id: p.id, key, ok })
    setHoverMode('bench')
  }
  function benchOut() {
    useDesignStore.getState().setHoverBench(null)
    setHoverMode('pan')
  }
  function benchClick(e: ThreeEvent<MouseEvent>) {
    e.stopPropagation()
    const h = useDesignStore.getState().hoverBench
    if (h && h.id === p.id && (h.ok || p.benches?.includes(h.key))) useDesignStore.getState().toggleBench(p.id, h.key)
  }

  const [tx, ty] = treeSpot(p)
  const treeX = flipped ? p.n * MODULE - tx : tx
  const tree = treeOf(p)
  return (
    <group matrixAutoUpdate={false} matrix={m} userData={{ uiId: live ? `planter:${p.id}` : undefined }} onPointerDown={pick} onPointerOver={pick}>
      {items}
      <Soil has={has} n={p.n} m={rows} />
      <Tree seed={p.id} at={[treeX, RIM, -ty]} {...tree} />
      {p.light && <Uplight at={[treeX + 0.7, RIM - SOIL_DOWN, -ty]} reach={tree.clear} />}
    </group>
  )
}

/**
 * The uplight (12-21): a small ground fixture in the soil beside the trunk, aimed up into the
 * crown, with a faint beam to show it's there. Sizes are typical, not chosen [assumption].
 */
function Uplight({ at, reach }: { at: [number, number, number]; reach: number }) {
  return (
    <group position={at}>
      <mesh material={M.lamp} position={[0, 0.08, 0]} raycast={() => null}>
        <cylinderGeometry args={[0.15, 0.17, 0.16, 12]} />
      </mesh>
      <mesh material={M.lens} position={[0, 0.165, 0]} rotation-x={-Math.PI / 2} raycast={() => null}>
        <circleGeometry args={[0.11, 12]} />
      </mesh>
      <mesh material={M.beam} position={[-0.35, 0.17 + reach / 2, 0]} rotation-z={0.08} raycast={() => null}>
        <cylinderGeometry args={[1.1, 0.11, reach, 16, 1, true]} />
      </mesh>
    </group>
  )
}

/** The soil surface, just below the rim: one piece per cell, stopping short of the walls. */
function Soil({ has, n, m }: { has: (i: number, j: number) => boolean; n: number; m: number }) {
  const tiles = []
  for (let i = 0; i < n; i++)
    for (let j = 0; j < m; j++) {
      if (!has(i, j)) continue
      const x0 = i * MODULE + (has(i - 1, j) ? 0 : WALL)
      const x1 = (i + 1) * MODULE - (has(i + 1, j) ? 0 : WALL)
      const y0 = j * MODULE + (has(i, j - 1) ? 0 : WALL)
      const y1 = (j + 1) * MODULE - (has(i, j + 1) ? 0 : WALL)
      tiles.push(
        <mesh key={`${i},${j}`} position={[(x0 + x1) / 2, RIM - SOIL_DOWN, -(y0 + y1) / 2]} rotation-x={-Math.PI / 2} material={M.soil} receiveShadow raycast={() => null}>
          <planeGeometry args={[x1 - x0, y1 - y0]} />
        </mesh>,
      )
    }
  return <>{tiles}</>
}

type Drag =
  | { kind: 'draw'; z: LineZone; a: Anchor; reach: [number, number] }
  | { kind: 'grow'; p: Planter; z: LineZone; others: Planter[]; a: [number, number] }
  | { kind: 'move'; p: Planter; zones: Map<string, LineZone>; others: Planter[]; gi: number; gj: number; grab: XY; down: XY }

/** The planter clicked on, and the cell of it under the click, from the event's hits. */
function planterHit(e: ThreeEvent<PointerEvent>, planters: Planter[]) {
  for (const h of e.intersections) {
    const id = h.object.parent?.userData.uiId as string | undefined
    if (!id?.startsWith('planter:')) continue
    const p = planters.find((q) => q.id === id.slice(8))
    if (!p) continue
    const L = lineById(p.line)
    const grab: XY = [h.point.x, -h.point.z]
    const [s, t] = toFrame(L, grab)
    const gi = Math.max(0, Math.min(p.n - 1, Math.floor((s - L.s0 - p.k * SUB) / MODULE)))
    const gj = Math.max(0, Math.min(p.m - 1, Math.floor((t - p.r * SUB) / MODULE)))
    return { p, gi, gj, grab }
  }
  return null
}

/**
 * Invisible plane at sidewalk height for the draw tool. A drag that starts on a planter moves it
 * (it snaps to the grid and lands only where it fits). A drag that starts on a grid cell draws a
 * new planter, growing only onto cells of the grid as it was when the drag began.
 */
/**
 * The selected planter's grow cells (12-21): cells beside it it could grow onto, worked out on
 * the zone without it. Null when nothing is selected or it is being moved.
 */
function useGrow() {
  const lines = useCorridorLines()
  const planters = useDesignStore((s) => s.planters)
  const marks = useDesignStore((s) => s.marks)
  const selected = useDesignStore((s) => s.selected)
  const moving = useDesignStore((s) => s.moving)
  return useMemo(() => {
    const p = planters.find((q) => q.id === selected)
    if (!p || moving) return null
    const others = planters.filter((q) => q.id !== p.id)
    const z = zonesFor(lines, others, marks).get(p.line)
    if (!z) return null
    const cells = growCells(z, others, p)
    return { p, z, others, cells, keys: new Set(cells.map(([a, b]) => `${a},${b}`)) }
  }, [lines, planters, marks, selected, moving])
}

/** The grow cells drawn on the sidewalk: a light square with a "+", darker under the pointer. */
function GrowCells() {
  const g = useGrow()
  const hover = useDesignStore((s) => s.hoverGrow)
  const geom = useMemo(() => {
    if (!g) return null
    const L = lineById(g.p.line)
    const fill: number[] = []
    const lines: number[] = []
    const hot: number[] = []
    const P = (s: number, t: number) => {
      const q = fromFrame(L, s, t)
      return [q[0], CURB + 0.035, -q[1]]
    }
    for (const [i, j] of g.cells) {
      const s0 = L.s0 + g.p.k * SUB + i * MODULE + 0.15
      const t0 = g.p.r * SUB + j * MODULE + 0.15
      const s1 = s0 + MODULE - 0.3
      const t1 = t0 + MODULE - 0.3
      const sq = [...P(s0, t0), ...P(s1, t0), ...P(s1, t1), ...P(s0, t0), ...P(s1, t1), ...P(s0, t1)]
      ;(hover && hover[0] === i && hover[1] === j ? hot : fill).push(...sq)
      const sm = (s0 + s1) / 2
      const tm = (t0 + t1) / 2
      lines.push(...P(s0, t0), ...P(s1, t0), ...P(s1, t0), ...P(s1, t1), ...P(s1, t1), ...P(s0, t1), ...P(s0, t1), ...P(s0, t0))
      lines.push(...P(sm - 0.4, tm), ...P(sm + 0.4, tm), ...P(sm, tm - 0.4), ...P(sm, tm + 0.4)) // the +
    }
    const buf = (a: number[]) => new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(a, 3))
    return { fill: buf(fill), hot: buf(hot), lines: buf(lines) }
  }, [g, hover])
  if (!geom) return null
  return (
    <group>
      <mesh geometry={geom.fill} raycast={() => null}>
        <meshBasicMaterial color="#000000" transparent opacity={0.06} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      <mesh geometry={geom.hot} raycast={() => null}>
        <meshBasicMaterial color="#000000" transparent opacity={0.18} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      <lineSegments geometry={geom.lines} raycast={() => null}>
        <lineBasicMaterial color="#000000" transparent opacity={0.4} />
      </lineSegments>
    </group>
  )
}

function DrawPlane() {
  const lines = useCorridorLines()
  const planters = useDesignStore((s) => s.planters)
  const marks = useDesignStore((s) => s.marks)
  const grow = useGrow()
  const { setDraft, commitDraft, startMove, commitMove, setHoverCell, setHoverGrow, setHoverMode, setDragging } = useDesignStore.getState()
  // The grow cell under site point q, if any.
  const growAt = (q: XY): [number, number] | null => {
    if (!grow) return null
    const c = cellUnder(grow.p, q)
    return grow.keys.has(`${c[0]},${c[1]}`) ? c : null
  }
  const drag = useRef<Drag | null>(null)
  const [x0, y0, x1, y1] = site.extent
  const at = (e: ThreeEvent<PointerEvent>): XY => [e.point.x, -e.point.z]
  const update = (q: XY) => {
    const d = drag.current!
    const cur = useDesignStore.getState().draft
    if (d.kind === 'draw') {
      const next = growDraft(d.z, planters, d.a, q)
      if (!samePlanter(cur, next)) setDraft(next, d.reach)
    } else if (d.kind === 'grow') {
      const next = growTo(d.z, d.others, d.p, d.a, cellUnder(d.p, q))
      if (!samePlanter(cur, next)) setDraft(next)
    } else {
      const target: XY = [d.grab[0] + q[0] - d.down[0], d.grab[1] + q[1] - d.down[1]]
      const next = placeAt(d.zones, d.others, d.p, d.gi, d.gj, target)
      if (next && !samePlanter(cur, next)) setDraft(next) // else it stays at its last fit
    }
  }
  return (
    <mesh
      rotation-x={-Math.PI / 2}
      position={[(x0 + x1) / 2, CURB, -(y0 + y1) / 2]}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        const ph = planterHit(e, planters)
        const ga = ph ? null : growAt(at(e))
        if (ph) {
          const others = planters.filter((q) => q.id !== ph.p.id)
          drag.current = { kind: 'move', p: ph.p, zones: zonesFor(lines, others, marks), others, gi: ph.gi, gj: ph.gj, grab: ph.grab, down: at(e) }
          startMove(ph.p.id)
        } else if (ga && grow) {
          // Grow the selected planter: it is redrawn as a draft, like a move, and replaced on release.
          drag.current = { kind: 'grow', p: grow.p, z: grow.z, others: grow.others, a: ga }
          setHoverGrow(null)
          startMove(grow.p.id)
          update(at(e))
        } else {
          const zones = zonesFor(lines, planters, marks)
          const hit = cellAt(zones, at(e))
          if (!hit) return // left to the map controls: pan
          const z = zones.get(hit.line)!
          drag.current = { kind: 'draw', z, a: hit.cell, reach: reachOf(hit.cell) }
          setHoverCell(null)
          update(at(e))
        }
        setDragging(true)
        e.stopPropagation()
        ;(e.target as Element).setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        if (drag.current) return update(at(e))
        if (e.buttons) return // panning or turning the view
        // What a drag would do from here: move a planter, grow the selected one, draw from a cell, or pan.
        const onPlanter = !!planterHit(e, planters)
        const g = onPlanter ? null : growAt(at(e))
        setHoverGrow(g)
        const h = onPlanter || g ? null : cellAt(zonesFor(lines, planters, marks), at(e))
        const cur = useDesignStore.getState().hoverCell
        if (h?.line !== cur?.line || h?.cell.k !== cur?.cell.k || h?.cell.r !== cur?.cell.r) setHoverCell(h)
        setHoverMode(onPlanter ? 'move' : g ? 'grow' : h ? 'draw' : 'pan')
      }}
      onPointerLeave={() => {
        if (drag.current) return
        setHoverCell(null)
        setHoverGrow(null)
        setHoverMode('pan')
      }}
      onPointerUp={(e) => {
        const d = drag.current
        if (!d) return
        drag.current = null
        setDragging(false)
        ;(e.target as Element).releasePointerCapture(e.pointerId)
        if (d.kind === 'draw') commitDraft()
        else commitMove()
      }}
    >
      <planeGeometry args={[x1 - x0, y1 - y0]} />
      <meshBasicMaterial transparent opacity={0} depthWrite={false} />
    </mesh>
  )
}

export function Planters() {
  const planters = useDesignStore((s) => s.planters)
  const selected = useDesignStore((s) => s.selected)
  const draft = useDesignStore((s) => s.draft)
  const moving = useDesignStore((s) => s.moving)
  const tool = useDesignStore((s) => s.tool)
  return (
    <>
      {planters.map((p) => (p.id === moving ? null : <PlanterMesh key={p.id} p={p} state={p.id === selected ? 'selected' : 'normal'} />))}
      {draft && <PlanterMesh p={draft} state={moving ? 'selected' : 'draft'} />}
      {tool === 'draw' && <DrawPlane />}
      {tool === 'draw' && <GrowCells />}
    </>
  )
}
