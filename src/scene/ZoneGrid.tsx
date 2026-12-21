import { useMemo } from 'react'
import * as THREE from 'three'
import { fromFrame, MODULE } from '../site/geom'
import { lineById } from '../site/lines'
import { dotsOf, dragView, outlineOf, SUB, zonesFor, type LineZone } from '../site/zone'
import { useDesignStore } from '../state/useDesignStore'
import { useCorridorLines } from './corridor'
import { CURB } from './SiteLayers'

const H = CURB + 0.03

function segGeometry(zs: LineZone[]) {
  const pts: number[] = []
  for (const z of zs)
    for (const [s0, t0, s1, t1] of outlineOf(z)) {
      const a = fromFrame(z.line, s0, t0)
      const b = fromFrame(z.line, s1, t1)
      pts.push(a[0], H, -a[1], b[0], H, -b[1])
    }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
}

function dotGeometry(zs: LineZone[]) {
  const pts: number[] = []
  for (const z of zs)
    for (const [s, t] of dotsOf(z)) {
      const a = fromFrame(z.line, s, t)
      pts.push(a[0], H, -a[1])
    }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
}

/** The 3 x 3 ft cell under the pointer, with its 1 ft squares. */
function HoverCell() {
  const h = useDesignStore((s) => s.hoverCell)
  const geom = useMemo(() => {
    if (!h) return null
    const L = lineById(h.line)
    const s0 = L.s0 + h.cell.k * SUB
    const t0 = h.cell.r * SUB
    const P = (s: number, t: number) => {
      const p = fromFrame(L, s, t)
      return [p[0], H, -p[1]]
    }
    const fill = new THREE.BufferGeometry().setAttribute(
      'position',
      new THREE.Float32BufferAttribute([...P(s0, t0), ...P(s0 + MODULE, t0), ...P(s0 + MODULE, t0 + MODULE), ...P(s0, t0), ...P(s0 + MODULE, t0 + MODULE), ...P(s0, t0 + MODULE)], 3),
    )
    const pts: number[] = []
    for (let i = 0; i <= MODULE; i++) pts.push(...P(s0 + i, t0), ...P(s0 + i, t0 + MODULE), ...P(s0, t0 + i), ...P(s0 + MODULE, t0 + i))
    const lines = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
    return { fill, lines }
  }, [h])
  if (!geom) return null
  return (
    <>
      <mesh geometry={geom.fill} raycast={() => null}>
        <meshBasicMaterial color="#000000" transparent opacity={0.12} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      <lineSegments geometry={geom.lines} raycast={() => null}>
        <lineBasicMaterial color="#000000" transparent opacity={0.35} />
      </lineSegments>
    </>
  )
}

/**
 * Where planters can go (12-21): a rectangle around each buildable stretch, squared to whole
 * feet, with a 1 ft grid of dots inside. While drawing, the draft counts as placed, so the
 * rectangles update live.
 */
export function ZoneGrid() {
  const lines = useCorridorLines()
  const all = useDesignStore((s) => s.planters)
  const moving = useDesignStore((s) => s.moving)
  const tool = useDesignStore((s) => s.tool)
  const planters = useMemo(() => (moving ? all.filter((p) => p.id !== moving) : all), [all, moving])
  const draft = useDesignStore((s) => s.draft)
  const marks = useDesignStore((s) => s.marks)
  const reach = useDesignStore((s) => s.reach)
  const { outline, dots } = useMemo(() => {
    const before = zonesFor(lines, planters, marks)
    const after = draft ? zonesFor(lines, [...planters, draft], marks) : before
    const zs = lines.map((l) => {
      const z = after.get(l.id)!
      return draft && reach && draft.line === l.id ? dragView(before.get(l.id)!, z, reach) : z
    })
    return { outline: segGeometry(zs), dots: dotGeometry(zs) }
  }, [lines, planters, marks, draft, reach])
  return (
    <group>
      <points geometry={dots} raycast={() => null}>
        <pointsMaterial color="#000000" size={2.5} sizeAttenuation={false} transparent opacity={0.45} />
      </points>
      <lineSegments geometry={outline} raycast={() => null}>
        <lineBasicMaterial color="#000000" transparent opacity={0.75} />
      </lineSegments>
      {tool === 'draw' && <HoverCell />}
    </group>
  )
}
