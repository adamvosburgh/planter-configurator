import { useMemo } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { parkedCars } from '../site/parking'
import { carGeometry } from './furniture'
import { useCorridorLines } from './ZoneGrid'

/** Parked cars along the focus street, for scale. */
export function Cars() {
  const lines = useCorridorLines()
  const { mesh, edges } = useMemo(() => {
    const cars = parkedCars(lines)
    const g = carGeometry()
    const e = new THREE.EdgesGeometry(g, 50)
    const mesh = new THREE.InstancedMesh(g, new THREE.MeshLambertMaterial({ color: '#ffffff' }), cars.length)
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const up = new THREE.Vector3(0, 1, 0)
    const parts: THREE.BufferGeometry[] = []
    cars.forEach((c, i) => {
      m.compose(new THREE.Vector3(c.x, 0, -c.y), q.setFromAxisAngle(up, c.rot), new THREE.Vector3(1, 1, 1))
      mesh.setMatrixAt(i, m)
      parts.push(e.clone().applyMatrix4(m))
    })
    mesh.raycast = () => {} // not pickable
    return { mesh, edges: parts.length ? mergeGeometries(parts)! : new THREE.BufferGeometry() }
  }, [lines])
  return (
    <>
      <primitive object={mesh} />
      <lineSegments geometry={edges} raycast={() => null}>
        <lineBasicMaterial color="#8c8c88" />
      </lineSegments>
    </>
  )
}
