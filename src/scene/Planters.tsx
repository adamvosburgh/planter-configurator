import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { ThreeEvent } from '@react-three/fiber'
import { curbFrame, MODULE, type Frame } from '../site/geom'
import { site } from '../site/site'
import type { XY } from '../site/types'
import { cells, planterFromDrag, useDesignStore, type Planter } from '../state/useDesignStore'
import { CURB } from './SiteLayers'

export const PLANTER_H = 3 // ft, DOT's preferred height; one Option C cell is 3 x 3 x 3

const GAP = 0.08 // ft, drawn gap between cells so the joints read
const box = new THREE.BoxGeometry(MODULE - GAP, PLANTER_H, MODULE - GAP)
const edges = new THREE.EdgesGeometry(box)
const M = {
  normal: new THREE.MeshLambertMaterial({ color: '#ffffff' }),
  selected: new THREE.MeshLambertMaterial({ color: '#1a1a1a' }),
  draft: new THREE.MeshLambertMaterial({ color: '#ffffff', transparent: true, opacity: 0.6 }),
  edge: new THREE.LineBasicMaterial({ color: '#000000' }),
  edgeOn: new THREE.LineBasicMaterial({ color: '#ffffff' }),
}

function PlanterMesh({ p, state }: { p: Planter; state: 'normal' | 'selected' | 'draft' }) {
  const select = useDesignStore((s) => s.select)
  const rot = Math.atan2(p.u[1], p.u[0])
  const cs = useMemo(() => cells(p), [p])
  const pick = (e: ThreeEvent<PointerEvent | MouseEvent>) => {
    e.stopPropagation()
    select(p.id)
  }
  return (
    <group userData={{ uiId: state === 'draft' ? undefined : `planter:${p.id}` }} onPointerDown={state === 'draft' ? undefined : pick}>
      {cs.map(({ i, j, c }) => (
        <mesh key={`${i},${j}`} geometry={box} material={M[state]} position={[c[0], CURB + PLANTER_H / 2, -c[1]]} rotation-y={rot}>
          <lineSegments geometry={edges} material={state === 'selected' ? M.edgeOn : M.edge} raycast={() => null} />
        </mesh>
      ))}
    </group>
  )
}

/** Invisible plane at sidewalk height that turns a left-drag into a draft planter. */
function DrawPlane() {
  const setDraft = useDesignStore((s) => s.setDraft)
  const commitDraft = useDesignStore((s) => s.commitDraft)
  const start = useRef<{ f: Frame; a: XY } | null>(null)
  const [x0, y0, x1, y1] = site.extent
  const at = (e: ThreeEvent<PointerEvent>): XY => [e.point.x, -e.point.z]
  return (
    <mesh
      rotation-x={-Math.PI / 2}
      position={[(x0 + x1) / 2, CURB, -(y0 + y1) / 2]}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.stopPropagation()
        ;(e.target as Element).setPointerCapture(e.pointerId)
        const a = at(e)
        start.current = { f: curbFrame(a), a }
        setDraft(planterFromDrag(start.current.f, a, a))
      }}
      onPointerMove={(e) => {
        if (start.current) setDraft(planterFromDrag(start.current.f, start.current.a, at(e)))
      }}
      onPointerUp={(e) => {
        if (!start.current) return
        start.current = null
        ;(e.target as Element).releasePointerCapture(e.pointerId)
        commitDraft()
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
  const tool = useDesignStore((s) => s.tool)
  return (
    <>
      {planters.map((p) => (
        <PlanterMesh key={p.id} p={p} state={p.id === selected ? 'selected' : 'normal'} />
      ))}
      {draft && <PlanterMesh p={draft} state="draft" />}
      {tool === 'draw' && <DrawPlane />}
    </>
  )
}
