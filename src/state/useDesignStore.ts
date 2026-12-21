import { create } from 'zustand'
import { DEFAULT_FOCUS } from '../site/focus'
import { fromFrame, MODULE } from '../site/geom'
import { lineById } from '../site/lines'
import type { XY } from '../site/types'
import { CELL, SUB, type Anchor } from '../site/zone'

/**
 * One planter: n cells along a curb line from column k (SUB ft steps from the line's start),
 * m rows of cells across from row r (SUB ft steps from the curb).
 */
export interface Planter {
  id: string
  line: string
  side: Side // along the curb, or along the building line (DOT p.13)
  k: number
  n: number
  r: number
  m: number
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

export type Tool = 'draw' | 'erase' | 'door' | 'cellar'
/** What a left-drag would do where the pointer is (12-21: no separate pan tool). */
export type HoverMode = 'pan' | 'draw' | 'move' | 'erase'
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
  commitDraft: () => void
  addPlanter: (p: Planter) => void
  startMove: (id: string) => void
  commitMove: () => void
  eraseCell: (id: string, i: number) => void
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

export function cells(p: Planter) {
  const out: { i: number; j: number; c: XY }[] = []
  for (let i = 0; i < p.n; i++) for (let j = 0; j < p.m; j++) out.push({ i, j, c: cellCenter(p, i, j) })
  return out
}

/** Outline corners in site feet. */
export function outline(p: Planter): XY[] {
  const L = lineById(p.line)
  const s0 = L.s0 + p.k * SUB
  const s1 = s0 + p.n * MODULE
  const t0 = p.r * SUB
  const t1 = t0 + p.m * MODULE
  return [fromFrame(L, s0, t0), fromFrame(L, s1, t0), fromFrame(L, s1, t1), fromFrame(L, s0, t1)]
}

export const planterSize = (p: Planter) => ({ along: p.n * MODULE, across: p.m * MODULE })

/** Rotation of the planter's curb line, radians from +x. */
export const planterRot = (p: Planter) => {
  const { u } = lineById(p.line)
  return Math.atan2(u[1], u[0])
}

export const samePlanter = (a: Planter | null, b: Planter | null) =>
  !!a && !!b && a.line === b.line && a.side === b.side && a.k === b.k && a.n === b.n && a.r === b.r && a.m === b.m

export const useDesignStore = create<DesignState>((set, get) => ({
  focus: DEFAULT_FOCUS,
  planters: [],
  selected: null,
  draft: null,
  reach: null,
  hoverCell: null,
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
  setTool: (tool) => set({ tool, hover: null }),
  toggleLayer: (l) => set((s) => ({ layers: { ...s.layers, [l]: !s.layers[l] } })),
  setDraft: (draft, reach = null) => set({ draft, reach }),
  setHoverCell: (hoverCell) => set({ hoverCell }),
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
  /** Remove cell column i of a planter, splitting it in two if the cell was in the middle. */
  eraseCell: (id, i) =>
    set((s) => {
      const p = s.planters.find((q) => q.id === id)
      if (!p) return {}
      const parts: Planter[] = []
      if (i > 0) parts.push({ ...p, n: i })
      if (i < p.n - 1) parts.push({ ...p, k: p.k + (i + 1) * CELL, n: p.n - i - 1 })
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
