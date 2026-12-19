import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { MapControls } from 'three/examples/jsm/controls/MapControls.js'
import { useDesignStore } from '../state/useDesignStore'
import { bridge, SceneBridge } from './bridge'
import { FocusView } from './FocusView'
import { Planters } from './Planters'
import { SiteLayers } from './SiteLayers'

/** Right-drag turns, wheel zooms; left-drag pans in pan mode and draws in draw mode. */
function Controls() {
  const { camera, gl } = useThree()
  const tool = useDesignStore((s) => s.tool)
  const ref = useRef<MapControls | null>(null)
  useEffect(() => {
    const c = new MapControls(camera, gl.domElement)
    c.zoomToCursor = true
    c.minZoom = 0.3
    c.maxZoom = 25
    c.maxPolarAngle = Math.PI / 2 - 0.05
    c.update()
    ref.current = c
    bridge.controls = c
    return () => c.dispose()
  }, [camera, gl])
  useEffect(() => {
    const c = ref.current
    if (c) c.mouseButtons = { LEFT: tool === 'pan' ? THREE.MOUSE.PAN : null, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE }
  }, [tool])
  useFrame(() => ref.current?.update())
  return null
}

export function Scene() {
  const select = useDesignStore((s) => s.select)
  return (
    <Canvas
      orthographic
      flat // no tone mapping: whites stay white
      // Position and zoom are set by <FocusView/> from the focus property.
      camera={{ position: [400, 500, 300], zoom: 4.5, near: -5000, far: 10000 }}
      onPointerMissed={() => select(null)}
      onContextMenu={(e) => e.preventDefault()}
    >
      <color attach="background" args={['#ffffff']} />
      <ambientLight intensity={2.6} />
      <directionalLight position={[300, 800, 200]} intensity={1.2} />
      <Controls />
      <FocusView />
      <SiteLayers />
      <Planters />
      <SceneBridge />
    </Canvas>
  )
}
