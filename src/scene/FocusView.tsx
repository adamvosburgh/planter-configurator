import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { useThree } from '@react-three/fiber'
import { focusOn } from '../site/focus'
import { useDesignStore } from '../state/useDesignStore'
import { bridge } from './bridge'

// Framing (all [assumption], tuned by eye against the reference axon):
const VIEW_MIN = 110 // ft across the screen, at least
const VIEW_PER_FRONTAGE = 2.2 // or this many frontage lengths, if wider
const AZIMUTH = 40 // degrees the camera turns from straight-on toward looking along the street
const ELEVATION = 35 // degrees down
const CORRIDOR_LENGTH = 250 // ft each way along the street before the scene is cut
const CORRIDOR_MARGIN = 25 // ft past each property line, so the lots read as an edge

/** Frames the camera on the focus property's frontage and crops the scene to its street. */
export function FocusView() {
  const { camera, gl, size } = useThree()
  const bbl = useDesignStore((s) => s.focus)
  const f = useMemo(() => focusOn(bbl), [bbl])

  useEffect(() => {
    if (!f) return
    const rad = Math.PI / 180
    const tgt: [number, number] = [f.mid[0] + f.n[0] * (f.sidewalk / 2), f.mid[1] + f.n[1] * (f.sidewalk / 2)]
    const a = AZIMUTH * rad
    const d: [number, number] = [f.n[0] * Math.cos(a) + f.u[0] * Math.sin(a), f.n[1] * Math.cos(a) + f.u[1] * Math.sin(a)]
    const R = 600
    camera.position.set(tgt[0] + d[0] * R, R * Math.tan(ELEVATION * rad), -(tgt[1] + d[1] * R))
    const ortho = camera as THREE.OrthographicCamera
    ortho.zoom = size.width / Math.max(VIEW_MIN, f.length * VIEW_PER_FRONTAGE)
    ortho.updateProjectionMatrix()
    bridge.controls?.target.set(tgt[0], 0, -tgt[1])

    // Corridor: keep points within the box around the street (site x/y -> three x, -z).
    const c: [number, number] = [f.mid[0] + f.n[0] * (f.row / 2), f.mid[1] + f.n[1] * (f.row / 2)]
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
