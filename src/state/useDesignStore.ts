import { create } from 'zustand'
import { DEFAULT_FOCUS } from '../site/focus'
import { MODULE, SETBACK, fromFrame, toFrame, type Frame } from '../site/geom'
import type { XY } from '../site/types'

/** One planter: a rectangle of MODULE cells in the grid frame of its curb. */
export interface Planter extends Frame {
  id: string
  i0: number
  i1: number
  j0: number
  j1: number
}

export type Tool = 'pan' | 'draw'
export type Layer = 'buildings' | 'objects' | 'widths'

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
  tool: Tool
  layers: Record<Layer, boolean>
  hover: Hover | null
  setFocus: (bbl: string) => void
  setTool: (t: Tool) => void
  toggleLayer: (l: Layer) => void
  setDraft: (p: Planter | null) => void
  commitDraft: () => void
  select: (id: string | null) => void
  remove: (id: string) => void
  setHover: (h: Hover | null) => void
}

let next = 1

/** The planter covering the drag from a to b, both in site feet, in frame f. */
export function planterFromDrag(f: Frame, a: XY, b: XY): Planter {
  const [s0, t0] = toFrame(f, a)
  const [s1, t1] = toFrame(f, b)
  const cell = (v: number) => Math.floor(v / MODULE)
  // Drags are capped near the start cell so a slip doesn't fill a block (not a design rule).
  const clamp = (a: number, b: number, max: number) => Math.max(a - max, Math.min(a + max, b))
  const [ia, ja] = [cell(s0), cell(t0 - SETBACK)]
  const [ib, jb] = [clamp(ia, cell(s1), 30), clamp(ja, cell(t1 - SETBACK), 6)]
  return { ...f, id: 'draft', i0: Math.min(ia, ib), i1: Math.max(ia, ib), j0: Math.min(ja, jb), j1: Math.max(ja, jb) }
}

/** Center of cell (i, j), in site feet. */
export const cellCenter = (p: Planter, i: number, j: number) =>
  fromFrame(p, (i + 0.5) * MODULE, SETBACK + (j + 0.5) * MODULE)

export function cells(p: Planter) {
  const out: { i: number; j: number; c: XY }[] = []
  for (let i = p.i0; i <= p.i1; i++) for (let j = p.j0; j <= p.j1; j++) out.push({ i, j, c: cellCenter(p, i, j) })
  return out
}

/** Outline corners in site feet. */
export function outline(p: Planter): XY[] {
  const s0 = p.i0 * MODULE
  const s1 = (p.i1 + 1) * MODULE
  const t0 = SETBACK + p.j0 * MODULE
  const t1 = SETBACK + (p.j1 + 1) * MODULE
  return [fromFrame(p, s0, t0), fromFrame(p, s1, t0), fromFrame(p, s1, t1), fromFrame(p, s0, t1)]
}

export const planterSize = (p: Planter) => ({
  along: (p.i1 - p.i0 + 1) * MODULE,
  across: (p.j1 - p.j0 + 1) * MODULE,
})

export const useDesignStore = create<DesignState>((set, get) => ({
  focus: DEFAULT_FOCUS,
  planters: [],
  selected: null,
  draft: null,
  tool: 'draw',
  layers: { buildings: true, objects: true, widths: true },
  hover: null,
  setFocus: (focus) => set({ focus }),
  setTool: (tool) => set({ tool, hover: null }),
  toggleLayer: (l) => set((s) => ({ layers: { ...s.layers, [l]: !s.layers[l] } })),
  setDraft: (draft) => set({ draft }),
  commitDraft: () => {
    const d = get().draft
    if (!d) return
    const id = `P${next++}`
    set((s) => ({ planters: [...s.planters, { ...d, id }], draft: null, selected: id }))
  },
  select: (selected) => set({ selected }),
  remove: (id) => set((s) => ({ planters: s.planters.filter((p) => p.id !== id), selected: null })),
  setHover: (hover) => set({ hover }),
}))
