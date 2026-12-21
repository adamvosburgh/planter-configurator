import { create } from 'zustand'
import { DEFAULT_FOCUS } from '../site/focus'
import { fromFrame, MODULE } from '../site/geom'
import { lineById } from '../site/lines'
import type { XY } from '../site/types'
import { CELL, SUB, type Anchor } from '../site/zone'

/**
 * One planter: n cells along a curb line from column k (SUB ft steps from the line's start),
 * m rows of cells across from row r (SUB ft steps from the curb). n x m is its outer rectangle;
 * `missing` lists cells of it that aren't there ("i,j", i along, j across), which makes an L, S
 * or T (12-21). The 15 ft limit and the size rules apply to the outer rectangle (Adam, 12-21).
 */
export interface Planter {
  id: string
  line: string
  side: Side // along the curb, or along the building line (DOT p.13)
  k: number
  n: number
  r: number
  m: number
  missing?: string[]
  benches?: string[] // 3 ft metal bench modules, "i,j,face" (face -x, +x, -y, +y of cell i,j, in the planter's order) (12-21)
  light?: boolean // an uplight at the tree (12-21)
}

export type Side = 'curb' | 'bldg'

/**
 * A door or cellar door the user marked (12-21): a rectangle in a curb line's frame, s along the
 * curb and t from it, ft. A door is a thin strip at the building line. Both are hard limits.
 */
export interface Mark {
  id: string
  kind: 'door' | 'cellar'
  line: string
  s0: number
  s1: number
  t0: number
  t1: number
}

export type Tool = 'draw' | 'erase' | 'bench' | 'door' | 'cellar'
/** What a left-drag would do where the pointer is (12-21: no separate pan tool). */
export type HoverMode = 'pan' | 'draw' | 'move' | 'erase' | 'grow' | 'bench'
export type Layer = 'buildings' | 'objects' | 'cars' | 'widths'

export interface Hover {
  kind: 'object' | 'building'
  index: number
  x: number
  y: number
}

interface DesignState {
  focus: string // BBL of the property the view is framed on
  planters: Planter[]
  selected: string | null
  draft: Planter | null
  reach: [number, number] | null // columns the draft can still grow over
  hoverCell: { line: string; cell: Anchor } | null // draw tool: the cell under the pointer
  hoverGrow: [number, number] | null // draw tool: the cell beside the selected planter that a drag would grow it onto
  hoverBench: { id: string; key: string; ok: boolean } | null // bench tool: the wall under the pointer
  moving: string | null // planter being dragged to a new place; the draft is its new position
  tool: Tool
  layers: Record<Layer, boolean>
  hover: Hover | null
  hoverMode: HoverMode
  dragging: boolean // a draw or move drag is under way
  marks: Mark[]
  markDraft: Mark | null
  past: Snap[] // undo stack
  future: Snap[] // redo stack
  setHoverMode: (m: HoverMode) => void
  setDragging: (d: boolean) => void
  undo: () => void
  redo: () => void
  setFocus: (bbl: string) => void
  setTool: (t: Tool) => void
  toggleLayer: (l: Layer) => void
  setDraft: (p: Planter | null, reach?: [number, number] | null) => void
  setHoverCell: (h: { line: string; cell: Anchor } | null) => void
  setHoverGrow: (c: [number, number] | null) => void
  setHoverBench: (b: { id: string; key: string; ok: boolean } | null) => void
  toggleBench: (id: string, key: string) => void
  setLight: (id: string, on: boolean) => void
  commitDraft: () => void
  addPlanter: (p: Planter) => void
  startMove: (id: string) => void
  commitMove: () => void
  eraseCell: (id: string, i: number, j: number) => void
  select: (id: string | null) => void
  remove: (id: string) => void
  setHover: (h: Hover | null) => void
  setMarkDraft: (m: Mark | null) => void
  commitMark: () => void
  removeMark: (id: string) => void
}

/** What undo restores. */
interface Snap {
  planters: Planter[]
  marks: Mark[]
}

let next = 1

const HISTORY = 100 // undo steps kept

/** A change that undo can take back. */
const record = (s: { planters: Planter[]; marks: Mark[]; past: Snap[] }, planters: Planter[], marks = s.marks) => ({
  planters,
  marks,
  past: [...s.past, { planters: s.planters, marks: s.marks }].slice(-HISTORY),
  future: [],
})

const keep = (id: string | null, ps: Planter[]) => (id && ps.some((p) => p.id === id) ? id : null)

/** Center of cell (i, j) of the planter, in site feet. */
export function cellCenter(p: Planter, i: number, j: number): XY {
  const L = lineById(p.line)
  return fromFrame(L, L.s0 + p.k * SUB + (i + 0.5) * MODULE, p.r * SUB + (j + 0.5) * MODULE)
}

/** True if cell (i, j) of the outer rectangle is part of the planter. */
export const hasCell = (p: Planter, i: number, j: number) =>
  i >= 0 && i < p.n && j >= 0 && j < p.m && !p.missing?.includes(`${i},${j}`)

/** The planter's cells (i along, j across) in its own order. */
export function cellList(p: Planter): [number, number][] {
  const out: [number, number][] = []
  for (let i = 0; i < p.n; i++) for (let j = 0; j < p.m; j++) if (hasCell(p, i, j)) out.push([i, j])
  return out
}

export function cells(p: Planter) {
  return cellList(p).map(([i, j]) => ({ i, j, c: cellCenter(p, i, j) }))
}

/** Not a plain rectangle (an L, S, T...). */
export const irregular = (p: Planter) => !!p.missing?.length

/**
 * Where the tree stands, ft from the planter's corner (along, across), in its own order: the
 * middle of its cells; if that falls outside them (an L's notch), the nearest cell's center
 * [assumption, 12-21].
 */
export function treeSpot(p: Planter): [number, number] {
  const cs = cellList(p)
  const x = (cs.reduce((a, [i]) => a + i, 0) / cs.length + 0.5) * MODULE
  const y = (cs.reduce((a, [, j]) => a + j, 0) / cs.length + 0.5) * MODULE
  const inside = cs.some(([i, j]) => x >= i * MODULE - 1e-6 && x <= (i + 1) * MODULE + 1e-6 && y >= j * MODULE - 1e-6 && y <= (j + 1) * MODULE + 1e-6)
  if (inside) return [x, y]
  let best: [number, number] = [x, y]
  let bd = Infinity
  for (const [i, j] of cs) {
    const d = Math.hypot((i + 0.5) * MODULE - x, (j + 0.5) * MODULE - y)
    if (d < bd) [bd, best] = [d, [(i + 0.5) * MODULE, (j + 0.5) * MODULE]]
  }
  return best
}

/** True if some grid point has exactly two cells, corner to corner: no part closes that point. */
function pinched(cells: Set<string>) {
  const has = (a: number, b: number) => cells.has(`${a},${b}`)
  for (const key of cells) {
    const [i, j] = key.split(',').map(Number)
    for (const [a, b] of [[i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]]) {
      const q = [has(a - 1, b - 1), has(a, b - 1), has(a - 1, b), has(a, b)]
      if (q.filter(Boolean).length === 2 && q[0] === q[3]) return true
    }
  }
  return false
}

/**
 * The planter made of these cells (i, j relative to p's corner, may be outside its rectangle):
 * trimmed to their outer rectangle, keeping p's benches that are still on an outside wall. Null
 * if two cells would meet only at a corner. The cells must touch along sides (one piece).
 */
export function fromCells(p: Planter, cs: [number, number][]): Planter | null {
  const set = new Set(cs.map(([a, b]) => `${a},${b}`))
  if (!set.size || pinched(set)) return null
  const i0 = Math.min(...cs.map((c) => c[0]))
  const i1 = Math.max(...cs.map((c) => c[0]))
  const j0 = Math.min(...cs.map((c) => c[1]))
  const j1 = Math.max(...cs.map((c) => c[1]))
  const missing: string[] = []
  for (let a = i0; a <= i1; a++) for (let b = j0; b <= j1; b++) if (!set.has(`${a},${b}`)) missing.push(`${a - i0},${b - j0}`)
  const step: Record<string, [number, number]> = { '-x': [-1, 0], '+x': [1, 0], '-y': [0, -1], '+y': [0, 1] }
  const benches = (p.benches ?? []).flatMap((key) => {
    const [a, b, face] = key.split(',')
    const [da, db] = step[face]
    const i = +a
    const j = +b
    return set.has(`${i},${j}`) && !set.has(`${i + da},${j + db}`) ? [`${i - i0},${j - j0},${face}`] : []
  })
  const q: Planter = { ...p, k: p.k + i0 * CELL, n: i1 - i0 + 1, r: p.r + j0 * CELL, m: j1 - j0 + 1 }
  if (missing.length) q.missing = missing
  else delete q.missing
  if (benches.length) q.benches = benches
  else delete q.benches
  return q
}

/**
 * The planter(s) left after removing cell (i, j): split into pieces that touch along a side.
 * Null if the erase isn't allowed: it would leave two cells meeting only at a corner, which no
 * part closes [assumption, 12-21].
 */
export function withoutCell(p: Planter, i: number, j: number): Planter[] | null {
  const left = new Set(cellList(p).filter(([a, b]) => a !== i || b !== j).map(([a, b]) => `${a},${b}`))
  if (pinched(left)) return null
  const pieces: [number, number][][] = []
  const seen = new Set<string>()
  for (const [a0, b0] of cellList(p)) {
    const key = `${a0},${b0}`
    if (!left.has(key) || seen.has(key)) continue
    const piece: [number, number][] = []
    const todo = [key]
    seen.add(key)
    while (todo.length) {
      const [a, b] = todo.pop()!.split(',').map(Number)
      piece.push([a, b])
      for (const [da, db] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nk = `${a + da},${b + db}`
        if (left.has(nk) && !seen.has(nk)) (seen.add(nk), todo.push(nk))
      }
    }
    pieces.push(piece)
  }
  return pieces.map((piece) => fromCells(p, piece)!)
}

export const planterSize = (p: Planter) => ({ along: p.n * MODULE, across: p.m * MODULE })

/** Rotation of the planter's curb line, radians from +x. */
export const planterRot = (p: Planter) => {
  const { u } = lineById(p.line)
  return Math.atan2(u[1], u[0])
}

export const samePlanter = (a: Planter | null, b: Planter | null) =>
  !!a && !!b && a.line === b.line && a.side === b.side && a.k === b.k && a.n === b.n && a.r === b.r && a.m === b.m &&
  (a.missing ?? []).join(';') === (b.missing ?? []).join(';') &&
  (a.benches ?? []).join(';') === (b.benches ?? []).join(';') &&
  !!a.light === !!b.light

export const useDesignStore = create<DesignState>((set, get) => ({
  focus: DEFAULT_FOCUS,
  planters: [],
  selected: null,
  draft: null,
  reach: null,
  hoverCell: null,
  hoverGrow: null,
  hoverBench: null,
  moving: null,
  tool: 'draw',
  layers: { buildings: true, objects: true, cars: true, widths: true },
  hover: null,
  hoverMode: 'pan',
  dragging: false,
  marks: [],
  markDraft: null,
  past: [],
  future: [],
  setHoverMode: (hoverMode) => get().hoverMode !== hoverMode && set({ hoverMode }),
  setDragging: (dragging) => set({ dragging }),
  undo: () =>
    set((s) => {
      const prev = s.past[s.past.length - 1]
      if (!prev) return {}
      return { ...prev, past: s.past.slice(0, -1), future: [{ planters: s.planters, marks: s.marks }, ...s.future], selected: keep(s.selected, prev.planters) }
    }),
  redo: () =>
    set((s) => {
      const nxt = s.future[0]
      if (!nxt) return {}
      return { ...nxt, past: [...s.past, { planters: s.planters, marks: s.marks }], future: s.future.slice(1), selected: keep(s.selected, nxt.planters) }
    }),
  setFocus: (focus) => set({ focus }),
  setTool: (tool) => set({ tool, hover: null, hoverGrow: null, hoverBench: null }),
  toggleLayer: (l) => set((s) => ({ layers: { ...s.layers, [l]: !s.layers[l] } })),
  setDraft: (draft, reach = null) => set({ draft, reach }),
  setHoverCell: (hoverCell) => set({ hoverCell }),
  setHoverGrow: (hoverGrow) => {
    const cur = get().hoverGrow
    if (cur?.[0] !== hoverGrow?.[0] || cur?.[1] !== hoverGrow?.[1]) set({ hoverGrow })
  },
  setHoverBench: (hoverBench) => {
    const cur = get().hoverBench
    if (cur?.id !== hoverBench?.id || cur?.key !== hoverBench?.key || cur?.ok !== hoverBench?.ok) set({ hoverBench })
  },
  /** Add or remove one bench module. Adding is checked by the caller (benchOk). */
  toggleBench: (id, key) =>
    set((s) =>
      record(
        s,
        s.planters.map((p) => {
          if (p.id !== id) return p
          const has = p.benches?.includes(key)
          const benches = has ? p.benches!.filter((b) => b !== key) : [...(p.benches ?? []), key]
          const q: Planter = { ...p, benches }
          if (!benches.length) delete q.benches
          return q
        }),
      ),
    ),
  setLight: (id, on) => set((s) => record(s, s.planters.map((p) => (p.id === id ? { ...p, light: on } : p)))),
  commitDraft: () => {
    const d = get().draft
    if (!d) return
    const id = `P${next++}`
    set((s) => ({ ...record(s, [...s.planters, { ...d, id }]), draft: null, reach: null, selected: id }))
  },
  addPlanter: (p) => set((s) => ({ planters: [...s.planters, { ...p, id: `P${next++}` }] })),
  startMove: (id) => set((s) => ({ moving: id, selected: id, draft: s.planters.find((p) => p.id === id) ?? null, reach: null })),
  commitMove: () =>
    set((s) => {
      const old = s.planters.find((p) => p.id === s.moving) ?? null
      const changed = s.draft && !samePlanter(old, s.draft)
      return {
        ...(changed ? record(s, s.planters.map((p) => (p.id === s.moving ? { ...s.draft!, id: p.id } : p))) : {}),
        moving: null,
        draft: null,
      }
    }),
  /**
   * Remove one cell of a planter (12-21: one cell, not the whole column, so L, S and T shapes can
   * be made), splitting it where the rest no longer touches along a side.
   */
  eraseCell: (id, i, j) =>
    set((s) => {
      const p = s.planters.find((q) => q.id === id)
      const parts = p && withoutCell(p, i, j)
      if (!parts) return {}
      parts.forEach((q, n) => (q.id = n === 0 ? id : `P${next++}`))
      return { ...record(s, s.planters.flatMap((q) => (q.id === id ? parts : [q]))), selected: parts.length ? id : null }
    }),
  select: (selected) => set({ selected }),
  remove: (id) => set((s) => ({ ...record(s, s.planters.filter((p) => p.id !== id)), selected: null })),
  setHover: (hover) => set({ hover }),
  setMarkDraft: (markDraft) => set({ markDraft }),
  commitMark: () => {
    const d = get().markDraft
    if (!d) return
    set((s) => ({ ...record(s, s.planters, [...s.marks, { ...d, id: `M${next++}` }]), markDraft: null }))
  },
  removeMark: (id) => set((s) => record(s, s.planters, s.marks.filter((m) => m.id !== id))),
}))
