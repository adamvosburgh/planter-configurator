import { useMemo } from 'react'
import * as THREE from 'three'
import type { ThreeEvent } from '@react-three/fiber'
import { site } from '../site/site'
import type { Poly, XY } from '../site/types'
import { useDesignStore } from '../state/useDesignStore'

export const CURB = 0.5 // ft, sidewalk height above the roadway [assumption: 6 in. curb]
// Buildings are cut off at this height so the street stays visible [assumption: about one
// storefront]. The hover card still reports the real roof height.
export const CROP_H = 12

// Pale, after the reference axon: white sidewalks and lots on a light roadway.
const C = {
  road: '#ebebe8',
  sidewalk: '#ffffff',
  lot: '#ffffff',
  lotEdge: '#c9c9c5',
  building: '#f1f1ef',
  buildingEdge: '#a3a39f',
  curb: '#000000',
  object: '#8a8a86',
  canopy: '#a9ada6',
  narrow: '#d7301f', // < 12.5 ft: no planter (same red as the warnings)
  mid: '#f4a259', // 12.5–15 ft
  wide: '#2166ac', // >= 15 ft
}

function shapes(polys: Poly[]) {
  const v = (r: XY[]) => r.map(([x, y]) => new THREE.Vector2(x, y))
  return polys.map((p) => {
    const s = new THREE.Shape(v(p[0]))
    s.holes = p.slice(1).map((h) => new THREE.Path(v(h)))
    return s
  })
}

/** Footprint polygons extruded up from `base` (shapes are in site x/y; rotated into place). */
function extrude(polys: Poly[], depth: number) {
  const g = new THREE.ExtrudeGeometry(shapes(polys), { depth, bevelEnabled: false })
  g.rotateX(-Math.PI / 2)
  return g
}

function useHover(kind: 'object' | 'building') {
  const tool = useDesignStore((s) => s.tool)
  const setHover = useDesignStore((s) => s.setHover)
  if (tool !== 'pan') return {}
  return {
    onPointerMove: (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation()
      const index = e.instanceId ?? e.object.userData.index
      setHover({ kind, index, x: e.nativeEvent.clientX, y: e.nativeEvent.clientY })
    },
    onPointerOut: () => setHover(null),
  }
}

function Ground() {
  const [x0, y0, x1, y1] = site.extent
  return (
    <mesh rotation-x={-Math.PI / 2} position={[(x0 + x1) / 2, 0, -(y0 + y1) / 2]} userData={{ uiId: 'ground' }}>
      <planeGeometry args={[x1 - x0, y1 - y0]} />
      <meshBasicMaterial color={C.road} />
    </mesh>
  )
}

function Sidewalks() {
  const geom = useMemo(() => extrude(site.sidewalks, CURB), [])
  const curbs = useMemo(() => {
    const pts: number[] = []
    for (const l of [...site.curbs, ...site.pavementEdges])
      for (let i = 0; i < l.length - 1; i++) pts.push(l[i][0], CURB + 0.02, -l[i][1], l[i + 1][0], CURB + 0.02, -l[i + 1][1])
    return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
  }, [])
  return (
    <>
      <mesh geometry={geom} userData={{ uiId: 'sidewalk' }}>
        <meshBasicMaterial color={C.sidewalk} />
      </mesh>
      <lineSegments geometry={curbs}>
        <lineBasicMaterial color={C.curb} transparent opacity={0.5} />
      </lineSegments>
    </>
  )
}

function Lots() {
  const { fill, edges } = useMemo(() => {
    const polys = site.lotShapes.flatMap((l) => l.polys)
    const fill = new THREE.ShapeGeometry(shapes(polys))
    fill.rotateX(-Math.PI / 2)
    const pts: number[] = []
    for (const p of polys)
      for (const r of p) for (let i = 0; i < r.length - 1; i++) pts.push(r[i][0], 0.04, -r[i][1], r[i + 1][0], 0.04, -r[i + 1][1])
    const edges = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
    return { fill, edges }
  }, [])
  return (
    <>
      <mesh geometry={fill} position-y={0.02} userData={{ uiId: 'lots' }}>
        <meshBasicMaterial color={C.lot} />
      </mesh>
      <lineSegments geometry={edges} raycast={() => null}>
        <lineBasicMaterial color={C.lotEdge} />
      </lineSegments>
    </>
  )
}

function Buildings() {
  const hover = useHover('building')
  const items = useMemo(
    () =>
      site.buildings.map((b) => {
        const g = extrude(b.polys, Math.max(Math.min(b.h, CROP_H), 1))
        return { g, edges: new THREE.EdgesGeometry(g, 30) }
      }),
    [],
  )
  const mat = useMemo(() => new THREE.MeshLambertMaterial({ color: C.building }), [])
  const edgeMat = useMemo(() => new THREE.LineBasicMaterial({ color: C.buildingEdge }), [])
  return (
    <group {...hover}>
      {items.map(({ g, edges }, i) => (
        <mesh key={i} geometry={g} material={mat} userData={{ index: i, uiId: `building:${site.buildings[i].bin}` }}>
          <lineSegments geometry={edges} material={edgeMat} raycast={() => null} />
        </mesh>
      ))}
    </group>
  )
}

function Objects() {
  const hover = useHover('object')
  const { boxes, trunks, canopies } = useMemo(() => {
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const up = new THREE.Vector3(0, 1, 0)
    const boxes = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: C.object }), site.objects.length)
    site.objects.forEach((o, i) => {
      const t = site.objectTypes[o.type]
      const base = o.type === 'bike_corral' ? 0 : CURB
      q.setFromAxisAngle(up, o.rot)
      m.compose(new THREE.Vector3(o.x, base + t.h / 2, -o.y), q, new THREE.Vector3(t.l, t.h, t.w))
      boxes.setMatrixAt(i, m)
    })
    boxes.userData.ids = site.objects.map((o) => `object:${o.id}`)

    // Living street trees: trunk plus a see-through canopy [assumption: 12 ft trunk, 7 ft canopy radius]
    const trees = site.objects.filter((o) => o.type === 'tree_pit' && o.attrs.species)
    const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.4, 0.4, 12, 6), new THREE.MeshLambertMaterial({ color: C.object }), trees.length)
    const canopies = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(7, 0),
      new THREE.MeshLambertMaterial({ color: C.canopy, transparent: true, opacity: 0.3, depthWrite: false }),
      trees.length,
    )
    trees.forEach((o, i) => {
      trunks.setMatrixAt(i, m.makeTranslation(o.x, CURB + 6, -o.y))
      canopies.setMatrixAt(i, m.makeTranslation(o.x, CURB + 15, -o.y))
    })
    canopies.raycast = () => {} // don't block picks
    return { boxes, trunks, canopies }
  }, [])
  return (
    <>
      <primitive object={boxes} {...hover} />
      <primitive object={trunks} />
      <primitive object={canopies} />
    </>
  )
}

function Widths() {
  const geom = useMemo(() => {
    const pos: number[] = []
    const col: number[] = []
    const c = new THREE.Color()
    for (const [x, y, w] of site.widths) {
      pos.push(x, CURB + 0.05, -y)
      c.set(w < 12.5 ? C.narrow : w < 15 ? C.mid : C.wide)
      col.push(c.r, c.g, c.b)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
    return g
  }, [])
  return (
    <points geometry={geom} raycast={() => {}}>
      <pointsMaterial vertexColors size={2.5} sizeAttenuation={false} />
    </points>
  )
}

export const WIDTH_KEY = [
  { color: C.narrow, label: 'under 12.5 ft: no planter' },
  { color: C.mid, label: '12.5–15 ft' },
  { color: C.wide, label: '15 ft and over' },
]

export function SiteLayers() {
  const layers = useDesignStore((s) => s.layers)
  return (
    <>
      <Ground />
      <Lots />
      <Sidewalks />
      {layers.widths && <Widths />}
      {layers.objects && <Objects />}
      {layers.buildings && <Buildings />}
    </>
  )
}
