import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { MapControls } from 'three/examples/jsm/controls/MapControls.js'
import { useDesignStore } from '../state/useDesignStore'
import { bridge, SceneBridge } from './bridge'
import { DimLines } from './Dims'
import { FocusView } from './FocusView'
import { Marks } from './Marks'
import { Planters } from './Planters'
import { SiteLayers } from './SiteLayers'
import { ZoneGrid } from './ZoneGrid'

const SUN = new THREE.Vector3(400, 520, 260).normalize() // toward the light [assumption: ~45° up, so shadows show the shapes]

/**
 * The key light, with shadows. Its shadow box follows the view: centered on the orbit target and
 * a little larger than what's on screen, so the shadow map stays sharp at close zoom.
 */
function Sun() {
  const ref = useRef<THREE.DirectionalLight>(null)
  const { camera, size } = useThree()
  const last = useRef(0)
  useFrame(() => {
    const l = ref.current
    const t = bridge.controls?.target
    if (!l || !t) return
    l.target.position.copy(t)
    l.position.copy(t).addScaledVector(SUN, 500)
    l.target.updateMatrixWorld()
    const half = Math.min(400, Math.max(40, (0.8 * Math.max(size.width, size.height)) / (camera as THREE.OrthographicCamera).zoom))
    if (Math.abs(half - last.current) > 0.05 * last.current) {
      const c = l.shadow.camera
      c.left = c.bottom = -half
      c.right = c.top = half
      c.updateProjectionMatrix()
      last.current = half
    }
  })
  return (
    <directionalLight
      ref={ref}
      intensity={1.2}
      castShadow
      shadow-mapSize={[4096, 4096]}
      shadow-camera-near={1}
      shadow-camera-far={1500}
      shadow-bias={-0.0004}
      shadow-normalBias={0.04}
    />
  )
}

const CURSOR = { pan: 'grab', draw: 'crosshair', move: 'move', erase: 'pointer', grow: 'copy', bench: 'pointer' } // grow: the + cursor (12-21)

/** Right-drag turns, wheel zooms; left-drag pans in pan mode and draws in draw mode. */
function Controls() {
  const { camera, gl } = useThree()
  const mode = useDesignStore((s) => s.hoverMode)
  const ref = useRef<MapControls | null>(null)
  useEffect(() => {
    const c = new MapControls(camera, gl.domElement)
    c.zoomToCursor = true
    c.minZoom = 0.3
    c.maxZoom = 200 // px per ft: about 7 ft across the screen
    c.maxPolarAngle = Math.PI / 2 - 0.05
    c.update()
    ref.current = c
    bridge.controls = c
    return () => c.dispose()
  }, [camera, gl])
  // Left-drag pans unless the pointer is over something a drag would draw, move or erase.
  useEffect(() => {
    const c = ref.current
    if (c) c.mouseButtons = { LEFT: mode === 'pan' ? THREE.MOUSE.PAN : null, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE }
    gl.domElement.style.cursor = CURSOR[mode]
  }, [mode, gl])
  useFrame(() => ref.current?.update())
  return null
}

export function Scene() {
  const select = useDesignStore((s) => s.select)
  return (
    <Canvas
      orthographic
      shadows
      flat // no tone mapping: whites stay white
      // Position and zoom are set by <FocusView/> from the focus property.
      camera={{ position: [400, 500, 300], zoom: 4.5, near: -5000, far: 10000 }}
      onPointerMissed={() => select(null)}
      onContextMenu={(e) => e.preventDefault()}
    >
      <color attach="background" args={['#ffffff']} />
      <ambientLight intensity={2.6} />
      <Sun />
      <Controls />
      <FocusView />
      <SiteLayers />
      <ZoneGrid />
      <Planters />
      <Marks />
      <DimLines />
      <SceneBridge />
    </Canvas>
  )
}
