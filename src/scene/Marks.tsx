// Doors and cellar doors the user marks (12-21). A click on a facade, or on the sidewalk near
// one, places a standard-size door or cellar door at the building line there. Both are hard
// limits in the zone: 5 ft from a door (DOT's main-entrance rule), 3 ft from a cellar door (p.13–14).
import { useMemo } from 'react'
import * as THREE from 'three'
import type { ThreeEvent } from '@react-three/fiber'
import { fromFrame, sidewalkDepth, toFrame } from '../site/geom'
import { lineById, type Line } from '../site/lines'
import { site } from '../site/site'
import type { XY } from '../site/types'
import { SUB } from '../site/zone'
import { useDesignStore, type Mark } from '../state/useDesignStore'
import { useCorridorLines } from './corridor'
import { CURB } from './SiteLayers'

// Standard sizes [assumption, 12-21]: a single 3 ft entrance door; a two-leaf sidewalk cellar
// door 4 ft along the facade and 5 ft out from it.
const SIZE: Record<Mark['kind'], { along: number; out: number }> = { door: { along: 3, out: 0.25 }, cellar: { along: 4, out: 5 } }
const DOOR_H = 7 // ft, drawn height of a door [display only]
const CELLAR_H = 0.1 // ft above the sidewalk
const REACH = 12 // ft from the building line a click still places a mark

const M = {
  door: new THREE.MeshLambertMaterial({ color: '#3d3d3a' }),
  cellar: new THREE.MeshLambertMaterial({ color: '#77746c' }),
  ghost: new THREE.MeshLambertMaterial({ color: '#3d3d3a', transparent: true, opacity: 0.4 }),
  edge: new THREE.LineBasicMaterial({ color: '#000000' }),
}

const snap = (v: number) => Math.round(v / SUB) * SUB

/** The mark a click at site point p would place: at the nearest building line within REACH. */
function placeFor(lines: Line[], kind: Mark['kind'], p: XY): Mark | null {
  let best: { L: Line; s: number; D: number; d: number } | null = null
  for (const L of lines) {
    const [s, t] = toFrame(L, p)
    if (s < L.s0 || s > L.s1 || t < -1 || t > 50) continue
    const D = sidewalkDepth(L, s)
    const d = Math.abs(t - D)
    if (D > 0 && d <= REACH && (!best || d < best.d)) best = { L, s, D, d }
  }
  if (!best) return null
  const { L, s, D } = best
  const { along, out } = SIZE[kind]
  const s0 = snap(Math.max(L.s0, Math.min(L.s1 - along, s - along / 2)))
  return { id: 'draft', kind, line: L.id, s0, s1: s0 + along, t0: Math.max(0, D - out), t1: D }
}

function MarkMesh({ m, ghost }: { m: Mark; ghost?: boolean }) {
  const tool = useDesignStore((s) => s.tool)
  const removeMark = useDesignStore((s) => s.removeMark)
  const setHoverMode = useDesignStore((s) => s.setHoverMode)
  const { geo, edges, pos, rot } = useMemo(() => {
    const L = lineById(m.line)
    const h = m.kind === 'door' ? DOOR_H : CELLAR_H
    const geo = new THREE.BoxGeometry(m.s1 - m.s0, h, m.t1 - m.t0)
    const c = fromFrame(L, (m.s0 + m.s1) / 2, (m.t0 + m.t1) / 2)
    // Box x along the curb (three's -z is site +y, so a turn of atan2(u) about y lines it up).
    return { geo, edges: new THREE.EdgesGeometry(geo), pos: [c[0], CURB + h / 2, -c[1]] as [number, number, number], rot: Math.atan2(L.u[1], L.u[0]) }
  }, [m])
  const erase = !ghost && tool === 'erase'
  return (
    <mesh
      geometry={geo}
      material={ghost ? M.ghost : M[m.kind]}
      position={pos}
      rotation-y={rot}
      castShadow={!ghost && m.kind === 'door'}
      raycast={erase ? undefined : () => null}
      onPointerOver={erase ? (e) => (e.stopPropagation(), setHoverMode('erase')) : undefined}
      onPointerOut={erase ? () => setHoverMode('pan') : undefined}
      onClick={erase ? (e) => (e.stopPropagation(), removeMark(m.id), setHoverMode('pan')) : undefined}
    >
      <lineSegments geometry={edges} material={M.edge} raycast={() => null} />
    </mesh>
  )
}

/**
 * Invisible plane at sidewalk height for the door and cellar-door tools. Buildings let these
 * tools' pointer events through, so the nearest hit (often a facade) places the mark.
 */
function MarkPlane({ kind }: { kind: Mark['kind'] }) {
  const lines = useCorridorLines()
  const { setMarkDraft, commitMark, setHoverMode } = useDesignStore.getState()
  const [x0, y0, x1, y1] = site.extent
  const hitPoint = (e: ThreeEvent<PointerEvent | MouseEvent>): XY => {
    const h = e.intersections[0]?.point ?? e.point
    return [h.x, -h.z]
  }
  return (
    <mesh
      rotation-x={-Math.PI / 2}
      position={[(x0 + x1) / 2, CURB + 0.01, -(y0 + y1) / 2]}
      onPointerMove={(e) => {
        if (e.buttons) return setMarkDraft(null) // panning or turning the view
        const m = placeFor(lines, kind, hitPoint(e))
        setMarkDraft(m)
        setHoverMode(m ? 'draw' : 'pan')
      }}
      onPointerLeave={() => (setMarkDraft(null), setHoverMode('pan'))}
      onClick={(e) => {
        if (e.delta > 4) return // that was a pan
        const m = placeFor(lines, kind, hitPoint(e))
        if (!m) return
        setMarkDraft(m)
        commitMark()
      }}
    >
      <planeGeometry args={[x1 - x0, y1 - y0]} />
      <meshBasicMaterial transparent opacity={0} depthWrite={false} />
    </mesh>
  )
}

export function Marks() {
  const marks = useDesignStore((s) => s.marks)
  const draft = useDesignStore((s) => s.markDraft)
  const tool = useDesignStore((s) => s.tool)
  return (
    <>
      {marks.map((m) => (
        <MarkMesh key={m.id} m={m} />
      ))}
      {draft && <MarkMesh m={draft} ghost />}
      {(tool === 'door' || tool === 'cellar') && <MarkPlane kind={tool} />}
    </>
  )
}
