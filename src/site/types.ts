// Shape of data/production/site/<id>.json (written by data/processing/04_build_site.py).
// Coordinates are feet from the center of the site window: x east, y north.

export type XY = [number, number]
export type Ring = XY[]
export type Poly = Ring[] // outer ring first, then holes

export interface ObjectType {
  l: number // along the curb, ft
  w: number // across the curb, ft
  h: number
  label: string
}

export interface SiteObject {
  id: string
  type: string
  x: number
  y: number
  rot: number // curb direction, radians from +x
  attrs: Record<string, string | string[]>
}

export interface Lot {
  address?: string
  landUse?: string
  bldgClass?: string
  retailArea?: number
  comArea?: number
  floors?: string
  histDist?: string
  landmark?: string
  dining?: string[]
}

export interface Building {
  bin: string
  bbl: string
  h: number
  polys: Poly[]
}

export interface Site {
  id: string
  name: string
  crs: string
  units: string
  origin: XY
  window: [number, number, number, number]
  extent: [number, number, number, number]
  built: string
  objectTypes: Record<string, ObjectType>
  sidewalks: Poly[]
  curbs: XY[][]
  pavementEdges: XY[][]
  buildings: Building[]
  lots: Record<string, Lot>
  lotShapes: { bbl: string; polys: Poly[] }[]
  historic: Poly[]
  widths: [number, number, number][] // centerline points: x, y, sidewalk width
  objects: SiteObject[]
  infill?: Poly[] // slivers between sidewalk and lots, filled at sidewalk level
}
