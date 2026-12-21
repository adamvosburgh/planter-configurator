import { useEffect } from 'react'
import * as THREE from 'three'
import { useFrame, useThree } from '@react-three/fiber'

// Site feet (x east, y north, h up) -> three.js (y up).
export const to3 = (x: number, y: number, h = 0): [number, number, number] => [x, h, -y]

// DOM elements that follow a 3D point (warning markers, comment pins). Each frame the
// element is moved to the point's screen position.
const anchors = new Map<HTMLElement, THREE.Vector3>()

export function anchorRef(p: [number, number, number]) {
  let cur: HTMLElement | null = null
  return (el: HTMLElement | null) => {
    if (cur) anchors.delete(cur)
    cur = el
    if (el) anchors.set(el, new THREE.Vector3(...p))
  }
}

export interface Pick {
  id: string
  point: [number, number, number]
}

/** What the DOM side (comment tool) can ask of the scene. Filled in by <SceneBridge/>. */
export const bridge: {
  pick?: (clientX: number, clientY: number) => Pick | null
  project?: (p: [number, number, number]) => { x: number; y: number } | null
  view?: () => Record<string, unknown>
  controls?: { target: THREE.Vector3 }
  scene?: THREE.Scene // for dev checks
} = {}

function idOf(hit: THREE.Intersection): string | null {
  let o: THREE.Object3D | null = hit.object
  if (o.userData.ids && hit.instanceId !== undefined) return o.userData.ids[hit.instanceId]
  while (o) {
    if (o.userData.uiId) return o.userData.uiId
    o = o.parent
  }
  return null
}

export function SceneBridge() {
  const { camera, scene, gl } = useThree()
  useEffect(() => {
    bridge.scene = scene
    const ray = new THREE.Raycaster()
    const r1 = (v: number) => Math.round(v * 10) / 10
    bridge.pick = (cx, cy) => {
      const r = gl.domElement.getBoundingClientRect()
      ray.setFromCamera(new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1), camera)
      for (const hit of ray.intersectObjects(scene.children, true)) {
        const id = idOf(hit)
        if (id) return { id, point: hit.point.toArray().map(r1) as [number, number, number] }
      }
      return null
    }
    bridge.project = (p) => {
      const v = new THREE.Vector3(...p).project(camera)
      if (Math.abs(v.x) > 1.2 || Math.abs(v.y) > 1.2) return null
      const r = gl.domElement.getBoundingClientRect()
      return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height }
    }
    bridge.view = () => ({
      camera: camera.position.toArray().map(r1),
      zoom: r1((camera as THREE.OrthographicCamera).zoom),
      target: bridge.controls?.target.toArray().map(r1),
    })
  }, [camera, scene, gl])

  const v = new THREE.Vector3()
  useFrame(() => {
    const w = gl.domElement.clientWidth
    const h = gl.domElement.clientHeight
    anchors.forEach((p, el) => {
      v.copy(p).project(camera)
      el.style.transform = `translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px)`
    })
  })
  return null
}
