import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useFrame, type ThreeEvent } from '@react-three/fiber'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { curbFrame, fromFrame, toFrame, isCorner, onSidewalk, sidewalkDepth, widthAt } from '../site/geom'
import type { Line } from '../site/lines'
import { LANE, parkingSpans } from '../site/parking'
import { busStops, grates, markings, site } from '../site/site'
import { busOn } from '../site/zone'
import type { Poly, XY } from '../site/types'
import { useDesignStore } from '../state/useDesignStore'
import { furnitureGeometry } from './furniture'
import { useCorridorLines } from './corridor'

export const CURB = 0.5 // ft, sidewalk height above the roadway [assumption: 6 in. curb]
// Buildings are cut off at this height so the street stays visible [assumption: about one
// storefront]. The hover card still reports the real roof height.
export const CROP_H = 12

// Pale, after the reference axon: white sidewalks and lots on a light roadway.
const C = {
  road: '#e6e6e2',
  sidewalk: '#ffffff',
  lot: '#ffffff',
  lotEdge: '#c9c9c5',
  building: '#f1f1ef',
  buildingEdge: '#8f8f8b',
  curb: '#000000',
  object: '#d6d6d2',
  objectEdge: '#5c5c58',
  canopy: '#a9ada6',
  paint: '#ffffff',
  yellow: '#e3c46a',
  parking: '#8c8c88',
  parkingFill: '#dcdcd8',
  bus: '#b0574a', // bus stops: a muted bus-lane red, so they don't read as parking
  busFill: '#f2dcd7',
  grate: '#5c5c58', // subway grates and emergency exits, dark like the steel
}
const SHADOW = 0.2 // opacity of cast shadows on the ground and sidewalks

// Sidewalk width as a light tint of the sidewalk (12-19): the red, orange and blue of the width
// map, mixed toward white so the grid and planters read over it.
const TINT = {
  narrow: '#f6d1ce', // < 12.5 ft: no planter (#d7301f, the warning red, at 22%)
  mid: '#fce8d5', // 12.5–15 ft (#f4a259 at 25%)
  wide: '#d7e3f0', // >= 15 ft (#2166ac at 18%)
}

function shapes(polys: Poly[]) {
  const v = (r: XY[]) => r.map(([x, y]) => new THREE.Vector2(x, y))
  return polys.map((p) => {
    const s = new THREE.Shape(v(p[0]))
    s.holes = p.slice(1).map((h) => new THREE.Path(v(h)))
    return s
  })
}

/** Flat polygons in site x/y, laid on the ground. */
function flat(polys: Poly[]) {
  const g = new THREE.ShapeGeometry(shapes(polys))
  g.rotateX(-Math.PI / 2)
  return g
}

/** Footprint polygons extruded up (shapes are in site x/y; rotated into place). */
function extrude(polys: Poly[], depth: number) {
  const g = new THREE.ExtrudeGeometry(shapes(polys), { depth, bevelEnabled: false })
  g.rotateX(-Math.PI / 2)
  return g
}

function segs(lines: XY[][], h: number) {
  const pts: number[] = []
  for (const l of lines) for (let i = 0; i < l.length - 1; i++) pts.push(l[i][0], h, -l[i][1], l[i + 1][0], h, -l[i + 1][1])
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
}

// three's ShadowMaterial leaves out the clipping-plane code, so shadows showed outside the
// street crop. Patched in here.
const shadowMat = new THREE.ShadowMaterial({ transparent: true, opacity: SHADOW, depthWrite: false })
shadowMat.onBeforeCompile = (sh) => {
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\n#include <clipping_planes_pars_vertex>')
    .replace('#include <project_vertex>', '#include <project_vertex>\n#include <clipping_planes_vertex>')
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\n#include <clipping_planes_pars_fragment>')
    .replace('void main() {', 'void main() {\n#include <clipping_planes_fragment>')
}

/** A see-through surface that shows only the shadows falling on it. */
function ShadowCatcher({ geometry, y }: { geometry: THREE.BufferGeometry; y: number }) {
  return <mesh geometry={geometry} material={shadowMat} position-y={y} receiveShadow raycast={() => null} />
}

/** Hovering a building or object shows its data; a drag from it pans. */
function useHover(kind: 'object' | 'building') {
  const { setHover, setHoverMode, setHoverCell } = useDesignStore.getState()
  return {
    onPointerMove: (e: ThreeEvent<PointerEvent>) => {
      // The door tools reach through buildings to the facade (components behind handle it).
      const tool = useDesignStore.getState().tool
      if (tool === 'door' || tool === 'cellar') return setHover(null)
      e.stopPropagation()
      if (useDesignStore.getState().dragging || e.buttons) return setHover(null)
      setHoverMode('pan')
      setHoverCell(null)
      // Instanced objects map each instance to its index in site.objects.
      const index = e.instanceId !== undefined && e.object.userData.index ? e.object.userData.index[e.instanceId] : e.object.userData.index
      setHover({ kind, index, x: e.nativeEvent.clientX, y: e.nativeEvent.clientY })
    },
    onPointerOut: () => setHover(null),
  }
}

function Ground() {
  const [x0, y0, x1, y1] = site.extent
  const plane = useMemo(() => new THREE.PlaneGeometry(x1 - x0, y1 - y0).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, 0, -(y0 + y1) / 2), [x0, y0, x1, y1])
  return (
    <>
      <mesh geometry={plane} userData={{ uiId: 'ground' }}>
        <meshBasicMaterial color={C.road} />
      </mesh>
      <ShadowCatcher geometry={plane} y={0.03} />
    </>
  )
}

/** Paint on the roadway: crosswalks, stop bars, lane lines, arrows (laid out from the centerline). */
function Markings() {
  const { white, yellow } = useMemo(() => ({ white: flat(markings.white.map((r) => [r])), yellow: flat(markings.yellow.map((r) => [r])) }), [])
  return (
    <group position-y={0.015}>
      <mesh geometry={white} raycast={() => null}>
        <meshBasicMaterial color={C.paint} />
      </mesh>
      <mesh geometry={yellow} raycast={() => null}>
        <meshBasicMaterial color={C.yellow} />
      </mesh>
    </group>
  )
}

function Sidewalks() {
  const { geom, top, curbs, curbFoot } = useMemo(() => {
    const lines = [...site.curbs, ...site.pavementEdges]
    return {
      geom: extrude(site.sidewalks, CURB),
      top: flat([...site.sidewalks, ...site.lotShapes.flatMap((l) => l.polys), ...(site.infill ?? [])]),
      curbs: segs(lines, CURB + 0.02),
      curbFoot: segs(lines, 0.04), // where the curb meets the roadway
    }
  }, [])
  return (
    <>
      <mesh geometry={geom} userData={{ uiId: 'sidewalk' }}>
        <meshBasicMaterial color={C.sidewalk} />
      </mesh>
      <ShadowCatcher geometry={top} y={CURB + 0.02} />
      <lineSegments geometry={curbs} raycast={() => null}>
        <lineBasicMaterial color={C.curb} transparent opacity={0.5} />
      </lineSegments>
      <lineSegments geometry={curbFoot} raycast={() => null}>
        <lineBasicMaterial color={C.curb} transparent opacity={0.25} />
      </lineSegments>
    </>
  )
}

function Lots() {
  const { fill, edges } = useMemo(() => {
    const polys = site.lotShapes.flatMap((l) => l.polys)
    return { fill: flat([...polys, ...(site.infill ?? [])]), edges: segs(polys.flat(), CURB + 0.03) }
  }, [])
  return (
    <>
      {/* At sidewalk level, just under it, so buildings stand on the sidewalk */}
      <mesh geometry={fill} position-y={CURB - 0.01} userData={{ uiId: 'lots' }}>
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
    // Raised a hair above the sidewalk so the base outline isn't lost in it
    <group {...hover} position-y={CURB + 0.02}>
      {items.map(({ g, edges }, i) => (
        // No cast shadows: the buildings are cropped, so theirs would be the wrong length.
        <mesh key={i} geometry={g} material={mat} receiveShadow userData={{ index: i, uiId: `building:${site.buildings[i].bin}` }}>
          <lineSegments geometry={edges} material={edgeMat} raycast={() => null} />
        </mesh>
      ))}
    </group>
  )
}

function Objects() {
  const hover = useHover('object')
  const { meshes, edges, trunks, trunkEdges, canopies } = useMemo(() => {
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const up = new THREE.Vector3(0, 1, 0)
    const mat = new THREE.MeshLambertMaterial({ color: C.object })
    const byType = new Map<string, number[]>()
    site.objects.forEach((o, i) => {
      if (!site.objectTypes[o.type]) return
      const key = o.type === 'bench' && /backless/i.test(String(o.attrs.model ?? '')) ? 'bench_backless' : o.type
      const list = byType.get(key)
      if (list) list.push(i)
      else byType.set(key, [i])
    })
    const meshes: THREE.InstancedMesh[] = []
    const edgeParts: THREE.BufferGeometry[] = []
    for (const [type, idx] of byType) {
      const g = furnitureGeometry(type, site.objectTypes[site.objects[idx[0]].type])
      const e = new THREE.EdgesGeometry(g, 50)
      const im = new THREE.InstancedMesh(g, mat, idx.length)
      im.castShadow = true
      idx.forEach((i, n) => {
        const o = site.objects[i]
        // Local +z faces the street: turn half around if the curb is on the other side.
        const { v } = curbFrame([o.x, o.y])
        const rot = Math.sin(o.rot) * -v[0] + -Math.cos(o.rot) * -v[1] < 0 ? o.rot + Math.PI : o.rot
        q.setFromAxisAngle(up, rot)
        m.compose(new THREE.Vector3(o.x, type === 'bike_corral' ? 0 : CURB, -o.y), q, new THREE.Vector3(1, 1, 1))
        im.setMatrixAt(n, m)
        edgeParts.push(e.clone().applyMatrix4(m))
      })
      im.userData.ids = idx.map((i) => `object:${site.objects[i].id}`)
      im.userData.index = idx
      meshes.push(im)
    }
    const edges = mergeGeometries(edgeParts)!

    // Living street trees: trunk plus a see-through canopy [assumption: 12 ft trunk, 7 ft canopy radius]
    const trees = site.objects.filter((o) => o.type === 'tree_pit' && o.attrs.species)
    const trunkGeo = new THREE.CylinderGeometry(0.4, 0.4, 12, 8)
    const trunks = new THREE.InstancedMesh(trunkGeo, mat, trees.length)
    trunks.castShadow = true
    const canopies = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(7, 0),
      new THREE.MeshLambertMaterial({ color: C.canopy, transparent: true, opacity: 0.3, depthWrite: false }),
      trees.length,
    )
    const te = new THREE.EdgesGeometry(trunkGeo, 50)
    const trunkParts: THREE.BufferGeometry[] = []
    trees.forEach((o, i) => {
      trunks.setMatrixAt(i, m.makeTranslation(o.x, CURB + 6, -o.y))
      trunkParts.push(te.clone().applyMatrix4(m))
      canopies.setMatrixAt(i, m.makeTranslation(o.x, CURB + 15, -o.y))
    })
    canopies.raycast = () => {} // don't block picks
    const trunkEdges = trunkParts.length ? mergeGeometries(trunkParts)! : new THREE.BufferGeometry()
    return { meshes, edges, trunks, trunkEdges, canopies }
  }, [])
  return (
    <>
      {meshes.map((im) => (
        <primitive key={im.uuid} object={im} {...hover} />
      ))}
      <lineSegments geometry={edges} raycast={() => null}>
        <lineBasicMaterial color={C.objectEdge} />
      </lineSegments>
      <primitive object={trunks} />
      <lineSegments geometry={trunkEdges} raycast={() => null}>
        <lineBasicMaterial color={C.objectEdge} />
      </lineSegments>
      <primitive object={canopies} />
    </>
  )
}

interface LaneSpan {
  L: Line
  a: number
  b: number
}

/** Stretches of the curb lane: one outlined rectangle each, with a label painted on the lane. */
function LaneSpans({ spans, label, fill, stroke }: { spans: LaneSpan[]; label: string; fill: string; stroke: string }) {
  const group = useRef<THREE.Group>(null)
  const fwd = useMemo(() => new THREE.Vector3(), [])
  // Keep each label reading upright: flip it when its top faces away from the top of the screen.
  useFrame(({ camera }) => {
    camera.getWorldDirection(fwd)
    group.current?.children.forEach((m) => {
      const r = m.userData.rot as number
      const up = -Math.sin(r) * fwd.x - Math.cos(r) * fwd.z
      m.rotation.z = up < 0 ? r + Math.PI : r
    })
  })
  const lab = labelOf(label)
  const { outline, geo, labels } = useMemo(() => {
    const rings: XY[][] = []
    const labels: { x: number; y: number; rot: number }[] = []
    for (const { L, a, b } of spans) {
      const P = (s: number, t: number) => fromFrame(L, s, t)
      rings.push([P(a, -0.5), P(b, -0.5), P(b, -LANE), P(a, -LANE), P(a, -0.5)])
      const [x, y] = P((a + b) / 2, -LANE / 2 - 0.25)
      labels.push({ x, y, rot: Math.atan2(L.u[1], L.u[0]) })
    }
    return { outline: segs(rings, 0.04), geo: flat(rings.map((r) => [r])), labels }
  }, [spans])
  return (
    <>
      <mesh geometry={geo} position-y={0.012} raycast={() => null}>
        <meshBasicMaterial color={fill} />
      </mesh>
      <lineSegments geometry={outline} raycast={() => null}>
        <lineBasicMaterial color={stroke} />
      </lineSegments>
      <group ref={group}>
        {labels.map((l, i) => (
          <mesh key={i} geometry={lab.geo} material={lab.mat} position={[l.x, 0.04, -l.y]} rotation={[-Math.PI / 2, 0, l.rot]} userData={{ rot: l.rot }} raycast={() => null} />
        ))}
      </group>
    </>
  )
}

/** Where cars can park (weekday 1 PM). */
function Parking() {
  const lines = useCorridorLines()
  const spans = useMemo(() => parkingSpans(lines), [lines])
  return <LaneSpans spans={spans} label="parking" fill={C.parkingFill} stroke={C.parking} />
}

/** Bus stops (12-21): the curb zone the bus uses, and a pole at each bus stop sign. */
function BusStops() {
  const lines = useCorridorLines()
  const spans = useMemo(() => lines.flatMap((L) => busOn(L).map(([a, b]) => ({ L, a, b }))), [lines])
  const poles = useMemo(() => {
    const parts: THREE.BufferGeometry[] = []
    for (const { signs: ss } of busStops)
      for (const p of ss) {
        // Snap the sign to its curb (the data puts it 2 ft out in the roadway), then 1 ft onto the sidewalk.
        let best: { L: Line; s: number; t: number } | null = null
        for (const L of lines) {
          const [s, t] = toFrame(L, p)
          if (s < L.s0 || s > L.s1 || t > 3 || t < -12) continue
          if (!best || Math.abs(t) < Math.abs(best.t)) best = { L, s, t }
        }
        if (!best) continue
        const [x, y] = fromFrame(best.L, best.s, SIGN.t)
        const rot = Math.atan2(best.L.u[1], best.L.u[0])
        const pole = new THREE.BoxGeometry(SIGN.pole, SIGN.h, SIGN.pole).translate(0, SIGN.h / 2, 0)
        // The plate faces along the street, toward the oncoming bus.
        const plate = new THREE.BoxGeometry(0.05, SIGN.plateH, SIGN.plateW).translate(0, SIGN.h - SIGN.plateH / 2, 0)
        for (const g of [pole, plate]) {
          g.rotateY(rot).translate(x, CURB, -y)
          parts.push(g.toNonIndexed())
        }
      }
    const geo = parts.length ? mergeGeometries(parts)! : new THREE.BufferGeometry()
    return { geo, edges: new THREE.EdgesGeometry(geo, 1) }
  }, [lines])
  return (
    <>
      <LaneSpans spans={spans} label="bus stop" fill={C.busFill} stroke={C.bus} />
      <mesh geometry={poles.geo} castShadow raycast={() => null}>
        <meshLambertMaterial color={C.object} />
      </mesh>
      <lineSegments geometry={poles.edges} raycast={() => null}>
        <lineBasicMaterial color={C.objectEdge} />
      </lineSegments>
    </>
  )
}

// A bus stop sign [assumption: typical sizes, 1 ft in from the curb].
const SIGN = { t: 1, pole: 0.2, h: 9, plateW: 1.5, plateH: 2 }

// A label painted flat on the lane: one canvas texture per text, reused.
const labels = new Map<string, { geo: THREE.PlaneGeometry; mat: THREE.MeshBasicMaterial }>()
function labelOf(text: string) {
  const hit = labels.get(text)
  if (hit) return hit
  const cv = document.createElement('canvas')
  cv.width = 256
  cv.height = 64
  const ctx = cv.getContext('2d')!
  ctx.fillStyle = '#7a7a76'
  ctx.font = '500 40px "Roboto Mono", monospace'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, 128, 34)
  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  const out = {
    geo: new THREE.PlaneGeometry(6, 1.5), // ft
    mat: new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }),
  }
  labels.set(text, out)
  return out
}

const NARROW = 12.5
const WIDE = 15
const MIN_RUN = 5 // ft: shorter runs of one width class take their neighbor's class [assumption]
const GAP_OK = 3 // ft: the walk to the building line steps over gaps this short (tree pits, grates)

/**
 * The sidewalk, tinted by width class, along each curb line of the focus street (12-21: drawn
 * as strips square to the curb, so class changes run straight across the sidewalk). The corner
 * quadrants stay white.
 */
function WidthTint() {
  const lines = useCorridorLines()
  const geoms = useMemo(() => {
    const quads: Record<keyof typeof TINT, number[]> = { narrow: [], mid: [], wide: [] }
    const depth = (L: Line, s: number) => {
      let t = 0
      let last = 0
      while (t < 40) {
        t += 0.5
        if (onSidewalk(fromFrame(L, s, t))) last = t
        else if (t - last > GAP_OK) break
      }
      return last
    }
    for (const L of lines) {
      const n = Math.floor(L.s1 - L.s0)
      const cls: (keyof typeof TINT | null)[] = []
      const ds: number[] = []
      for (let k = 0; k < n; k++) {
        const s = L.s0 + k + 0.5
        const d = depth(L, s)
        const W = widthAt(fromFrame(L, s, 3))
        // In a corner quadrant the walk runs on along the cross street's sidewalk, past the width.
        const corner = d > W + 4 || isCorner(L, s, d, W)
        ds.push(d)
        const w = sidewalkDepth(L, s) // the tint's class uses the same per-column width as the zone (12-21)
        cls.push(d < 1 || corner ? null : w < NARROW ? 'narrow' : w < WIDE ? 'mid' : 'wide')
      }
      // Short runs take the class of the run before them (or after, at the start).
      for (let k = 0; k < n; ) {
        let e = k
        while (e < n && cls[e] === cls[k]) e++
        if (cls[k] && e - k < MIN_RUN) {
          const take = (k > 0 ? cls[k - 1] : null) ?? (e < n ? cls[e] : null)
          if (take) for (let i = k; i < e; i++) cls[i] = take
        }
        k = e
      }
      for (let k = 0; k < n; k++) {
        const c = cls[k]
        if (!c) continue
        const s0 = L.s0 + k
        const s1 = Math.min(L.s1, s0 + 1)
        const a = fromFrame(L, s0, 0)
        const b = fromFrame(L, s1, 0)
        const cc = fromFrame(L, s1, ds[k])
        const d = fromFrame(L, s0, ds[k])
        quads[c].push(a[0], 0, -a[1], b[0], 0, -b[1], cc[0], 0, -cc[1], a[0], 0, -a[1], cc[0], 0, -cc[1], d[0], 0, -d[1])
      }
    }
    return (Object.keys(quads) as (keyof typeof TINT)[]).map((k) => ({
      k,
      g: new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(quads[k], 3)),
    }))
  }, [lines])
  return (
    <group position-y={CURB + 0.01}>
      {geoms.map(({ k, g }) => (
        <mesh key={k} geometry={g} raycast={() => null}>
          <meshBasicMaterial color={TINT[k]} side={THREE.DoubleSide} />
        </mesh>
      ))}
    </group>
  )
}

export const WIDTH_KEY = [
  { color: TINT.narrow, label: 'under 12.5 ft: no planter' },
  { color: TINT.mid, label: '12.5–15 ft' },
  { color: TINT.wide, label: '15 ft and over' },
]

/** Subway ventilation grates and emergency exits (planimetric 2022), flat on the sidewalk. */
function Grates() {
  const { fill, edges } = useMemo(() => {
    const parts: THREE.BufferGeometry[] = []
    for (const ring of [...grates.grates, ...grates.exits]) {
      const g = new THREE.ShapeGeometry(new THREE.Shape(ring.map(([x, y]) => new THREE.Vector2(x, y))))
      g.rotateX(-Math.PI / 2) // shape y (site north) -> three -z
      parts.push(g.toNonIndexed())
    }
    const fill = parts.length ? mergeGeometries(parts)! : new THREE.BufferGeometry()
    return { fill, edges: new THREE.EdgesGeometry(fill, 1) }
  }, [])
  return (
    <group position-y={CURB + 0.015}>
      <mesh geometry={fill} raycast={() => null} receiveShadow>
        <meshLambertMaterial color={C.grate} transparent opacity={0.55} depthWrite={false} />
      </mesh>
      <lineSegments geometry={edges} raycast={() => null}>
        <lineBasicMaterial color={C.objectEdge} />
      </lineSegments>
    </group>
  )
}

export function SiteLayers() {
  const layers = useDesignStore((s) => s.layers)
  return (
    <>
      <Ground />
      <Markings />
      <Lots />
      <Sidewalks />
      {layers.widths && <WidthTint />}
      {layers.objects && <Objects />}
      {layers.objects && <Grates />}
      {layers.cars && <Parking />}
      <BusStops />
      {layers.buildings && <Buildings />}
    </>
  )
}
