// The placeholder tree: a low-poly stand-in for a Japanese tree lilac (short trunk, a few
// upswept limbs, a rounded crown of clumps), drawn ghosted because the species isn't settled.
import { useMemo } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

const M = {
  wood: new THREE.MeshLambertMaterial({ color: '#d2d2cd', transparent: true, opacity: 0.45, depthWrite: false }),
  leaf: new THREE.MeshLambertMaterial({ color: '#c9ccc4', transparent: true, opacity: 0.22, depthWrite: false }),
  edge: new THREE.LineBasicMaterial({ color: '#5a5a55', transparent: true, opacity: 0.35, depthWrite: false }),
}

/** A small seeded random, so a planter's tree keeps its shape between renders. */
function rng(seed: string) {
  let h = 2166136261
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  return () => ((h = Math.imul(h ^ (h >>> 15), 2246822507)), ((h >>> 0) % 10000) / 10000)
}

/** A limb from a to b, as a tapered prism. */
function limb(a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number) {
  const d = b.clone().sub(a)
  const g = new THREE.CylinderGeometry(r1, r0, d.length(), 5, 1)
  g.translate(0, d.length() / 2, 0)
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()))
  g.translate(a.x, a.y, a.z)
  return g.toNonIndexed()
}

/** Tree geometry in feet, base of the trunk at the origin. The crown is fitted to exactly
 * `spread` wide and spans `clear` to `clear + crown` above the base, so the dims are true. */
function lilac(seed: string, spread: number, crown: number, clear: number) {
  const rand = rng(seed)
  const R = spread / 2
  const rt = 0.08 + spread * 0.012 // trunk radius
  const rc = R * 0.55 // clump radius
  // A rounded crown: five clumps around the middle, one on top, jittered.
  const clumps: THREE.BufferGeometry[] = []
  const centers: THREE.Vector3[] = []
  for (let i = 0; i < 6; i++) {
    const a = (i / 5) * Math.PI * 2 + rand() * 0.8
    const out = i < 5 ? (R - rc) * (0.85 + rand() * 0.3) : 0
    const c = new THREE.Vector3(Math.cos(a) * out, i < 5 ? 0.45 + (rand() - 0.5) * 0.2 : 1, Math.sin(a) * out)
    const g = new THREE.IcosahedronGeometry(rc * (i < 5 ? 0.85 + rand() * 0.25 : 1), 0)
    g.scale(1, 0.8, 1)
    g.rotateY(rand() * Math.PI)
    g.translate(c.x, c.y * crown, c.z)
    clumps.push(g.toNonIndexed())
    centers.push(new THREE.Vector3(c.x, c.y * crown, c.z))
  }
  const leaf = mergeGeometries(clumps)!
  leaf.computeBoundingBox()
  const b = leaf.boundingBox!
  const fit = new THREE.Matrix4()
    .makeTranslation(0, clear, 0)
    .multiply(new THREE.Matrix4().makeScale(spread / Math.max(b.max.x - b.min.x, b.max.z - b.min.z), crown / (b.max.y - b.min.y), spread / Math.max(b.max.x - b.min.x, b.max.z - b.min.z)))
    .multiply(new THREE.Matrix4().makeTranslation(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2))
  leaf.applyMatrix4(fit)
  // Limbs fork at the top of the bare trunk and run up and out to the clumps.
  const fork = new THREE.Vector3(0, clear, 0)
  const wood = [limb(new THREE.Vector3(), fork, rt, rt * 0.85)]
  for (const c of centers.slice(0, 5)) wood.push(limb(fork, c.applyMatrix4(fit), rt * 0.6, rt * 0.3))
  return { wood: mergeGeometries(wood)!, leaf, edges: new THREE.EdgesGeometry(leaf, 25) }
}

/** The tree, standing on the soil at the given point of the planter's frame. */
export function Tree({ seed, at, spread, crown, clear }: { seed: string; at: [number, number, number]; spread: number; crown: number; clear: number }) {
  const g = useMemo(() => lilac(seed, spread, crown, clear), [seed, spread, crown, clear])
  return (
    <group position={at}>
      <mesh geometry={g.wood} material={M.wood} raycast={() => null} renderOrder={3} />
      <mesh geometry={g.leaf} material={M.leaf} raycast={() => null} renderOrder={3} />
      <lineSegments geometry={g.edges} material={M.edge} raycast={() => null} renderOrder={3} />
    </group>
  )
}
