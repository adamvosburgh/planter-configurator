import { useMemo } from 'react'
import * as THREE from 'three'
import { dimsOf, type Dim } from '../site/dims'
import { useDesignStore } from '../state/useDesignStore'
import { CURB } from './SiteLayers'

export const DIM_H = CURB + 0.06 // drawn just above the sidewalk and the grid
const TICK = 0.5 // ft, half-length of the end ticks

/** Dims of the planter being drawn or moved, else of the selected planter. */
export function useDims(): Dim[] {
  const planters = useDesignStore((s) => s.planters)
  const draft = useDesignStore((s) => s.draft)
  const selected = useDesignStore((s) => s.selected)
  const moving = useDesignStore((s) => s.moving)
  return useMemo(() => {
    const p = draft ?? planters.find((q) => q.id === selected)
    if (!p) return []
    return dimsOf(p, planters.filter((q) => q.id !== moving && q.id !== p.id))
  }, [planters, draft, selected, moving])
}

/** Dimension lines with end ticks. Labels are DOM (components/DimLabels). */
export function DimLines() {
  const dims = useDims()
  const geom = useMemo(() => {
    const pts: number[] = []
    for (const { a, b, za, zb, tick, note } of dims) {
      if (note) continue
      const ha = za === undefined ? DIM_H : CURB + za
      const hb = zb === undefined ? DIM_H : CURB + zb
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
      const n = tick ?? [-(b[1] - a[1]) / len, (b[0] - a[0]) / len]
      pts.push(a[0], ha, -a[1], b[0], hb, -b[1])
      for (const [p, h] of [[a, ha], [b, hb]] as const) pts.push(p[0] - n[0] * TICK, h, -(p[1] - n[1] * TICK), p[0] + n[0] * TICK, h, -(p[1] + n[1] * TICK))
    }
    return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
  }, [dims])
  return (
    <lineSegments geometry={geom} raycast={() => null} renderOrder={2}>
      <lineBasicMaterial color="#000000" depthTest={false} />
    </lineSegments>
  )
}
