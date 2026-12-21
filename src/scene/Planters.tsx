import { useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import type { ThreeEvent } from '@react-three/fiber'
import { fromFrame, MODULE, toFrame } from '../site/geom'
import { lineById } from '../site/lines'
import { site } from '../site/site'
import type { XY } from '../site/types'
import { cellAt, growDraft, placeAt, reachOf, SUB, zonesFor, type Anchor, type LineZone } from '../site/zone'
import { samePlanter, useDesignStore, type Planter } from '../state/useDesignStore'
import { pick as pickPart, place, PART_LIFT, useParts, wallsOf } from './modules'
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
  const [over, setOver] = useState<number | null>(null) // cell column under the eraser
  const { m, flipped } = useMemo(() => frameOf(p), [p])
  const live = state !== 'draft'
  // Draw: the event passes on to the draw plane, which selects and moves (the no-op handlers are
  // what make r3f hit-test the planter at all: on press, and on hover for the move cursor).
  const pick = live && tool === 'draw' ? () => {} : undefined
  const erase = live && tool === 'erase'
  const rows = p.m
  const items = []
  for (let li = 0; li < p.n; li++)
    for (let lj = 0; lj < rows; lj++) {
      const i = flipped ? p.n - 1 - li : li // cell column in the planter's own order
      const part = pickPart(wallsOf(li, lj, p.n, rows))
      const geo = parts && part ? parts[part[0]] : null
      const at = geo && part ? place(part[0], part[1], li, lj) : null
      const hot = erase && over === i
      items.push(
        <mesh
          key={`${li},${lj}`}
          geometry={geo ? geo.mesh : box}
          material={hot ? M.erase : M[state]}
          position={at ? [at.x, 0, at.z] : [MODULE * (li + 0.5), PLANTER_H / 2 - PART_LIFT, -MODULE * (lj + 0.5)]}
          rotation-y={at ? at.rotY : 0}
          userData={{ cell: i }}
          castShadow={state !== 'draft'}
          receiveShadow
          onPointerOver={erase ? (e) => (e.stopPropagation(), setOver(i), setHoverMode('erase')) : undefined}
          onPointerOut={erase ? () => (setOver((o) => (o === i ? null : o)), setHoverMode('pan')) : undefined}
          onClick={erase ? (e) => (e.stopPropagation(), eraseCell(p.id, i), setOver(null), setHoverMode('pan')) : undefined}
        >
          <lineSegments geometry={geo ? geo.edges : edges} material={state === 'selected' && !hot ? M.edgeOn : M.edge} raycast={() => null} />
        </mesh>,
      )
    }
  return (
    <group matrixAutoUpdate={false} matrix={m} userData={{ uiId: live ? `planter:${p.id}` : undefined }} onPointerDown={pick} onPointerOver={pick}>
      {items}
      <Soil p={p} />
      <Tree seed={p.id} at={[(p.n * MODULE) / 2, RIM, (-p.m * MODULE) / 2]} {...treeOf(p)} />
    </group>
  )
}

/** The soil surface, just below the rim. */
function Soil({ p }: { p: Planter }) {
  const w = p.n * MODULE - 2 * WALL
  const d = p.m * MODULE - 2 * WALL
  return (
    <mesh position={[(p.n * MODULE) / 2, RIM - SOIL_DOWN, (-p.m * MODULE) / 2]} rotation-x={-Math.PI / 2} material={M.soil} receiveShadow raycast={() => null}>
      <planeGeometry args={[w, d]} />
    </mesh>
  )
}

type Drag =
  | { kind: 'draw'; z: LineZone; a: Anchor; reach: [number, number] }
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
function DrawPlane() {
  const lines = useCorridorLines()
  const planters = useDesignStore((s) => s.planters)
  const marks = useDesignStore((s) => s.marks)
  const { setDraft, commitDraft, startMove, commitMove, setHoverCell, setHoverMode, setDragging } = useDesignStore.getState()
  const drag = useRef<Drag | null>(null)
  const [x0, y0, x1, y1] = site.extent
  const at = (e: ThreeEvent<PointerEvent>): XY => [e.point.x, -e.point.z]
  const update = (q: XY) => {
    const d = drag.current!
    const cur = useDesignStore.getState().draft
    if (d.kind === 'draw') {
      const next = growDraft(d.z, planters, d.a, q)
      if (!samePlanter(cur, next)) setDraft(next, d.reach)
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
        if (ph) {
          const others = planters.filter((q) => q.id !== ph.p.id)
          drag.current = { kind: 'move', p: ph.p, zones: zonesFor(lines, others, marks), others, gi: ph.gi, gj: ph.gj, grab: ph.grab, down: at(e) }
          startMove(ph.p.id)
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
        // What a drag would do from here: move a planter, draw from a cell, or pan.
        const onPlanter = !!planterHit(e, planters)
        const h = onPlanter ? null : cellAt(zonesFor(lines, planters, marks), at(e))
        const cur = useDesignStore.getState().hoverCell
        if (h?.line !== cur?.line || h?.cell.k !== cur?.cell.k || h?.cell.r !== cur?.cell.r) setHoverCell(h)
        setHoverMode(onPlanter ? 'move' : h ? 'draw' : 'pan')
      }}
      onPointerLeave={() => {
        if (drag.current) return
        setHoverCell(null)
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
    </>
  )
}
