import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { useThree } from '@react-three/fiber'
import { CORRIDOR_LENGTH, CORRIDOR_MARGIN, focusOn, streetCenter } from '../site/focus'
import { corridorLines } from '../site/lines'
import { plantNear, zonesFor } from '../site/zone'
import { cells, useDesignStore } from '../state/useDesignStore'
import { bridge } from './bridge'

// Framing (all [assumption], tuned by eye against the reference axon):
// 12-21: it's an object configurator, so the view opens close on a planter in front of the property.
const VIEW = 32 // ft across the screen
const START_CELLS = 3 // the starting planter: 9 ft, inside DOT's 6–10 ft range
const AZIMUTH = 40 // degrees the camera turns from straight-on toward looking along the street
const ELEVATION = 35 // degrees down

/** Frames the camera on the focus property's frontage and crops the scene to its street. */
export function FocusView() {
  const { camera, gl, size } = useThree()
  const bbl = useDesignStore((s) => s.focus)
  const f = useMemo(() => focusOn(bbl), [bbl])

  useEffect(() => {
    if (!f) return
    const rad = Math.PI / 180
    let tgt: [number, number] = [f.mid[0] + f.n[0] * (f.sidewalk / 2), f.mid[1] + f.n[1] * (f.sidewalk / 2)]
    // A starting planter, where it fits nearest the middle of the frontage.
    const st = useDesignStore.getState()
    if (!st.planters.length) {
      const lines = corridorLines(f)
      const p = plantNear(zonesFor(lines, st.planters, st.marks), tgt, START_CELLS, f.n)
      if (p) st.addPlanter(p)
    }
    const first = useDesignStore.getState().planters[0]
    if (first) {
      const cs = cells(first)
      tgt = [cs.reduce((a, c) => a + c.c[0], 0) / cs.length, cs.reduce((a, c) => a + c.c[1], 0) / cs.length]
    }
    const a = AZIMUTH * rad
    const d: [number, number] = [f.n[0] * Math.cos(a) + f.u[0] * Math.sin(a), f.n[1] * Math.cos(a) + f.u[1] * Math.sin(a)]
    const R = 600
    camera.position.set(tgt[0] + d[0] * R, R * Math.tan(ELEVATION * rad), -(tgt[1] + d[1] * R))
    const ortho = camera as THREE.OrthographicCamera
    ortho.zoom = size.width / VIEW
    ortho.updateProjectionMatrix()
    bridge.controls?.target.set(tgt[0], 0, -tgt[1])

    // Corridor: keep points within the box around the street (site x/y -> three x, -z).
    const c = streetCenter(f)
    const plane = (ax: [number, number], half: number, sign: number) => {
      const nx = -sign * ax[0]
      const ny = -sign * ax[1]
      return new THREE.Plane(new THREE.Vector3(nx, 0, -ny), half + sign * (ax[0] * c[0] + ax[1] * c[1]))
    }
    gl.clippingPlanes = [
      plane(f.u, CORRIDOR_LENGTH, 1),
      plane(f.u, CORRIDOR_LENGTH, -1),
      plane(f.n, f.row / 2 + CORRIDOR_MARGIN, 1),
      plane(f.n, f.row / 2 + CORRIDOR_MARGIN, -1),
    ]
  }, [f, camera, gl, size.width])
  return null
}
