// Soil and the placeholder tree (12-21). One tree per planter, centered (DOT p.19). Its size
// comes from the soil: module dimensions are soil dimensions, no freeboard (decisions 12-18).
import type { Planter } from '../state/useDesignStore'
import { MODULE } from './geom'

const DEPTH = 3 // ft of soil: one module
export const SOIL_TOP = 3 // ft above the sidewalk: soil fills to the rim (no freeboard, 12-18)

/** Soil in a planter, cubic feet. */
export const soilCf = (p: Planter) => (p.n * p.m - (p.missing?.length ?? 0)) * MODULE * MODULE * DEPTH

const CF_PER_SF = 2 // [assumption: urban-forestry rule of thumb, ~2 cf of soil per sf of crown projection; not checked]
const SPREAD_MAX = 20 // ft [assumption: Japanese tree lilac's mature spread, from memory]
const CROWN_RATIO = 0.8 // crown height / crown width [assumption: a lilac's rounded crown]
const CLEAR = 4 // ft of bare trunk above the soil, so the crown starts about head height off the sidewalk [assumption]

/** The tree the soil supports: crown width and height, and bare trunk, in ft. */
export function treeOf(p: Planter) {
  const spread = Math.min(SPREAD_MAX, Math.sqrt((4 * soilCf(p)) / CF_PER_SF / Math.PI))
  return { spread, crown: spread * CROWN_RATIO, clear: CLEAR }
}
